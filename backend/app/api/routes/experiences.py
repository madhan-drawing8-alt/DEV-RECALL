"""User-scoped engineering experience CRUD routes."""

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.serializers import get_owned_project_or_404, serialize_experience
from app.core.exceptions import AppError
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.experience import EngineeringExperience
from app.models.project import Project
from app.models.user import User
from app.schemas.experience import (
    ExperienceCreate,
    ExperienceResponse,
    ExperienceType,
    ExperienceUpdate,
    PaginatedExperiencesResponse,
    VerificationStatus,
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
    summary="Create an engineering experience inside an owned project",
)
def create_experience(
    payload: ExperienceCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExperienceResponse:
    """Record a new engineering experience scoped to a user-owned project."""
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
    )
    db.add(experience)
    db.commit()
    db.refresh(experience)

    return serialize_experience(experience, project.name)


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
    summary="Update an existing engineering experience",
)
def update_experience(
    experience_id: str,
    payload: ExperienceUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExperienceResponse:
    """Update fields on an engineering experience owned by the authenticated user."""
    experience, project = _get_owned_experience_or_404(
        db, experience_id, current_user.id
    )
    update_data = payload.model_dump(exclude_unset=True)

    if "project_id" in update_data and update_data["project_id"] is not None:
        target_project = get_owned_project_or_404(
            db, update_data["project_id"], current_user.id
        )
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

    db.add(experience)
    db.commit()
    db.refresh(experience)

    return serialize_experience(experience, project.name)


@router.delete(
    "/{experience_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an engineering experience",
)
def delete_experience(
    experience_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete an engineering experience belonging to the authenticated user."""
    experience, _ = _get_owned_experience_or_404(db, experience_id, current_user.id)
    db.delete(experience)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
