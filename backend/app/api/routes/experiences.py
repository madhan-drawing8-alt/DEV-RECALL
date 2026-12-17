"""User-scoped engineering experience CRUD routes with Hindsight sync."""

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_hindsight_service
from app.api.serializers import get_owned_project_or_404, serialize_experience
from app.core.exceptions import AppError
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.experience import EngineeringExperience
from app.models.project import Project
from app.models.user import User
from app.schemas.experience import (
    BatchSyncResponse,
    ExperienceCreate,
    ExperienceResponse,
    ExperienceType,
    ExperienceUpdate,
    PaginatedExperiencesResponse,
    VerificationStatus,
)
from app.services.hindsight import (
    HindsightService,
    apply_sync_result,
    build_project_bank_id,
    resolve_project_bank_id,
)

router = APIRouter(prefix="/experiences", tags=["experiences"])


def _get_owned_experience_or_404(
    db: Session,
    experience_id: str,
    owner_id: str,
) -> tuple[EngineeringExperience, Project]:
    row = db.execute(
        select(EngineeringExperience, Project)
        .join(Project, EngineeringExperience.project_id == Project.id)
        .where(
            EngineeringExperience.id == experience_id,
            Project.owner_id == owner_id,
        )
    ).first()
    if row is None:
        raise AppError(
            message="Engineering experience not found.",
            code="experience_not_found",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return row[0], row[1]


async def _sync_experience_to_hindsight(
    db: Session,
    experience: EngineeringExperience,
    project: Project,
    owner_id: str,
    hindsight_service: HindsightService,
) -> bool:
    """Ensure project bank exists, retain experience in Hindsight, and record outcome."""
    bank_id = resolve_project_bank_id(project, owner_id)
    if project.hindsight_bank_id != bank_id:
        project.hindsight_bank_id = bank_id
        db.add(project)
        db.commit()
        db.refresh(project)

    bank_res = await hindsight_service.ensure_project_bank(project, owner_id)
    if not bank_res.success and not bank_res.disabled:
        apply_sync_result(experience, project, bank_res)
        db.add(experience)
        db.commit()
        db.refresh(experience)
        return False

    sync_res = await hindsight_service.retain_experience(
        experience, project, owner_id
    )
    apply_sync_result(experience, project, sync_res)
    db.add(project)
    db.add(experience)
    db.commit()
    db.refresh(experience)
    return sync_res.disabled


@router.get(
    "",
    response_model=PaginatedExperiencesResponse,
    summary="List engineering experiences belonging to the authenticated user",
)
def list_experiences(
    project_id: str | None = Query(default=None),
    experience_type: ExperienceType | None = Query(default=None),
    verification_status: VerificationStatus | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedExperiencesResponse:
    """List experiences owned by the user with optional type, project, and status filters."""
    conditions = [Project.owner_id == current_user.id]
    if project_id:
        conditions.append(EngineeringExperience.project_id == project_id)
    if experience_type:
        conditions.append(EngineeringExperience.category == experience_type)
    if verification_status:
        conditions.append(
            EngineeringExperience.verification_status == verification_status
        )

    total = (
        db.scalar(
            select(func.count())
            .select_from(EngineeringExperience)
            .join(Project, EngineeringExperience.project_id == Project.id)
            .where(*conditions)
        )
        or 0
    )

    rows = db.execute(
        select(EngineeringExperience, Project.name)
        .join(Project, EngineeringExperience.project_id == Project.id)
        .where(*conditions)
        .order_by(
            EngineeringExperience.updated_at.desc(),
            EngineeringExperience.created_at.desc(),
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = [serialize_experience(exp, proj_name) for exp, proj_name in rows]
    return PaginatedExperiencesResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "",
    response_model=ExperienceResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an engineering experience and sync it to Hindsight",
)
async def create_experience(
    payload: ExperienceCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> ExperienceResponse:
    """Persist experience to SQLite first, then synchronize to Hindsight."""
    project = get_owned_project_or_404(db, payload.project_id, current_user.id)

    experience = EngineeringExperience(
        project_id=project.id,
        author_id=current_user.id,
        title=payload.title,
        category=payload.experience_type,
        summary=payload.description,
        problem_context=payload.problem_context,
        implementation_details=payload.implementation_details,
        tags=payload.technologies,
        verification_status=payload.verification_status,
        resolution=payload.resolution,
        source_ref=payload.source_ref,
        source_type="manual",
        hindsight_sync_status="pending",
    )
    db.add(experience)
    db.commit()
    db.refresh(experience)

    await _sync_experience_to_hindsight(
        db, experience, project, current_user.id, hindsight_service
    )
    return serialize_experience(experience, project.name)


@router.post(
    "/sync-pending",
    response_model=BatchSyncResponse,
    summary="Retry Hindsight sync for pending or failed user experiences",
)
async def sync_pending_experiences(
    project_id: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> BatchSyncResponse:
    """Safely retry Hindsight synchronization for unsynced owned experiences."""
    conditions = [
        Project.owner_id == current_user.id,
        EngineeringExperience.hindsight_sync_status.in_(["pending", "failed"]),
    ]
    if project_id:
        get_owned_project_or_404(db, project_id, current_user.id)
        conditions.append(EngineeringExperience.project_id == project_id)

    rows = db.execute(
        select(EngineeringExperience, Project)
        .join(Project, EngineeringExperience.project_id == Project.id)
        .where(*conditions)
        .order_by(EngineeringExperience.created_at.asc())
    ).all()

    synced_count = 0
    failed_count = 0
    any_disabled = not hindsight_service.is_enabled
    serialized_items: list[ExperienceResponse] = []

    for exp, proj in rows:
        disabled = await _sync_experience_to_hindsight(
            db, exp, proj, current_user.id, hindsight_service
        )
        if disabled:
            any_disabled = True
        elif exp.hindsight_sync_status == "synced":
            synced_count += 1
        else:
            failed_count += 1
        serialized_items.append(serialize_experience(exp, proj.name))

    return BatchSyncResponse(
        attempted=len(rows),
        synced=synced_count,
        failed=failed_count,
        disabled=any_disabled,
        items=serialized_items,
    )


@router.get(
    "/{experience_id}",
    response_model=ExperienceResponse,
    summary="Get a single engineering experience by ID",
)
def get_experience(
    experience_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExperienceResponse:
    """Fetch a single engineering experience belonging to the authenticated user."""
    experience, project = _get_owned_experience_or_404(
        db, experience_id, current_user.id
    )
    return serialize_experience(experience, project.name)


@router.patch(
    "/{experience_id}",
    response_model=ExperienceResponse,
    summary="Update an existing engineering experience and re-sync to Hindsight",
)
async def update_experience(
    experience_id: str,
    payload: ExperienceUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> ExperienceResponse:
    """Update SQLite record first, then upsert updated document in Hindsight."""
    experience, project = _get_owned_experience_or_404(
        db, experience_id, current_user.id
    )
    update_data = payload.model_dump(exclude_unset=True)
    old_project_id = experience.project_id
    old_bank_id = project.hindsight_bank_id or build_project_bank_id(
        current_user.id, old_project_id
    )
    moved_project = False

    if "project_id" in update_data and update_data["project_id"] is not None:
        target_project = get_owned_project_or_404(
            db, update_data["project_id"], current_user.id
        )
        if target_project.id != old_project_id:
            moved_project = True
            experience.project_id = target_project.id
            project = target_project

    if "title" in update_data and update_data["title"] is not None:
        experience.title = update_data["title"]
    if "experience_type" in update_data and update_data["experience_type"] is not None:
        experience.category = update_data["experience_type"]
    if "description" in update_data and update_data["description"] is not None:
        experience.summary = update_data["description"]
    if "problem_context" in update_data:
        experience.problem_context = update_data["problem_context"]
    if "implementation_details" in update_data:
        experience.implementation_details = update_data["implementation_details"]
    if "technologies" in update_data and update_data["technologies"] is not None:
        experience.tags = update_data["technologies"]
    if (
        "verification_status" in update_data
        and update_data["verification_status"] is not None
    ):
        experience.verification_status = update_data["verification_status"]
    if "resolution" in update_data:
        experience.resolution = update_data["resolution"]
    if "source_ref" in update_data:
        experience.source_ref = update_data["source_ref"]

    experience.hindsight_sync_status = "pending"
    db.add(experience)
    db.commit()
    db.refresh(experience)

    if moved_project:
        await hindsight_service.delete_experience_memory(experience.id, old_bank_id)

    await _sync_experience_to_hindsight(
        db, experience, project, current_user.id, hindsight_service
    )
    return serialize_experience(experience, project.name)


@router.post(
    "/{experience_id}/sync",
    response_model=ExperienceResponse,
    summary="Retry Hindsight synchronization for a single engineering experience",
)
async def sync_experience(
    experience_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> ExperienceResponse:
    """Safely retry retaining an owned engineering experience to Hindsight."""
    experience, project = _get_owned_experience_or_404(
        db, experience_id, current_user.id
    )
    await _sync_experience_to_hindsight(
        db, experience, project, current_user.id, hindsight_service
    )
    return serialize_experience(experience, project.name)


@router.delete(
    "/{experience_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an engineering experience from SQLite and Hindsight",
)
async def delete_experience(
    experience_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> Response:
    """Delete from SQLite first, then remove the Hindsight document if present."""
    experience, project = _get_owned_experience_or_404(
        db, experience_id, current_user.id
    )
    exp_id = experience.id
    bank_id = project.hindsight_bank_id or build_project_bank_id(
        current_user.id, project.id
    )
    should_cleanup = (
        experience.hindsight_memory_id is not None
        or experience.hindsight_sync_status == "synced"
    )

    db.delete(experience)
    db.commit()

    if should_cleanup:
        await hindsight_service.delete_experience_memory(exp_id, bank_id)

    return Response(status_code=status.HTTP_204_NO_CONTENT)
