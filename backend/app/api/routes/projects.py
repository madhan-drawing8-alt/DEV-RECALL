"""User-scoped project CRUD routes with isolated Hindsight bank provisioning."""

import re
import uuid

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.deps import get_hindsight_service
from app.api.serializers import get_owned_project_or_404, serialize_project
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.experience import EngineeringExperience
from app.models.github import GitHubRepositoryLink
from app.models.hindsight_sync_job import HindsightSyncJob
from app.models.project import Project
from app.models.user import User
from app.schemas.project import (
    PaginatedProjectsResponse,
    ProjectCreate,
    ProjectResponse,
    ProjectUpdate,
)
from app.services.hindsight import (
    HindsightService,
    build_project_bank_id,
    resolve_project_bank_id,
)
from app.services.hindsight_sync import HindsightSyncCoordinator

router = APIRouter(prefix="/projects", tags=["projects"])

SLUG_NON_ALNUM = re.compile(r"[^a-z0-9]+")


def _generate_unique_slug(db: Session, name: str, exclude_id: str | None = None) -> str:
    base = SLUG_NON_ALNUM.sub("-", name.lower()).strip("-") or "project"
    base = base[:120]
    candidate = base
    counter = 2

    while True:
        query = select(Project.id).where(Project.slug == candidate)
        if exclude_id is not None:
            query = query.where(Project.id != exclude_id)
        existing = db.scalar(query)
        if existing is None:
            return candidate
        if counter > 20:
            return f"{base[:110]}-{uuid.uuid4().hex[:8]}"
        candidate = f"{base}-{counter}"
        counter += 1


def _experience_counts_by_project(
    db: Session, project_ids: list[str]
) -> dict[str, int]:
    if not project_ids:
        return {}
    rows = db.execute(
        select(
            EngineeringExperience.project_id,
            func.count(EngineeringExperience.id),
        )
        .where(EngineeringExperience.project_id.in_(project_ids))
        .group_by(EngineeringExperience.project_id)
    ).all()
    return {project_id: count for project_id, count in rows}


def _project_experience_count(db: Session, project_id: str) -> int:
    return (
        db.scalar(
            select(func.count())
            .select_from(EngineeringExperience)
            .where(EngineeringExperience.project_id == project_id)
        )
        or 0
    )


def _github_links_by_project(
    db: Session, project_ids: list[str]
) -> dict[str, GitHubRepositoryLink]:
    if not project_ids:
        return {}
    links = db.scalars(
        select(GitHubRepositoryLink).where(
            GitHubRepositoryLink.project_id.in_(project_ids)
        )
    ).all()
    return {link.project_id: link for link in links}


def _project_github_link(
    db: Session, project_id: str
) -> GitHubRepositoryLink | None:
    return db.scalar(
        select(GitHubRepositoryLink).where(
            GitHubRepositoryLink.project_id == project_id
        )
    )


@router.get(
    "",
    response_model=PaginatedProjectsResponse,
    summary="List projects owned by the authenticated user",
)
def list_projects(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedProjectsResponse:
    """Return paginated projects belonging strictly to the authenticated user."""
    base_filter = Project.owner_id == current_user.id
    total = db.scalar(select(func.count()).select_from(Project).where(base_filter)) or 0

    projects = db.scalars(
        select(Project)
        .where(base_filter)
        .order_by(Project.updated_at.desc(), Project.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    project_ids = [p.id for p in projects]
    counts = _experience_counts_by_project(db, project_ids)
    links = _github_links_by_project(db, project_ids)
    items = [
        serialize_project(p, counts.get(p.id, 0), links.get(p.id))
        for p in projects
    ]

    return PaginatedProjectsResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post(
    "",
    response_model=ProjectResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new project and provision its isolated Hindsight bank",
)
async def create_project(
    payload: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> ProjectResponse:
    """Persist project to SQLite first, then idempotently provision its Hindsight bank."""
    project_id = str(uuid.uuid4())
    bank_id = build_project_bank_id(current_user.id, project_id)

    project = Project(
        id=project_id,
        name=payload.name,
        slug=_generate_unique_slug(db, payload.name),
        description=payload.description,
        technologies=payload.technologies,
        repository_url=payload.repository_url,
        status="active",
        hindsight_bank_id=bank_id,
        owner_id=current_user.id,
    )
    db.add(project)
    db.commit()
    db.refresh(project)

    await hindsight_service.ensure_project_bank(project, current_user.id)
    return serialize_project(project, experience_count=0)


@router.get(
    "/{project_id}",
    response_model=ProjectResponse,
    summary="Get a single owned project by ID",
)
def get_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Fetch a project owned by the authenticated user."""
    project = get_owned_project_or_404(db, project_id, current_user.id)
    return serialize_project(
        project,
        experience_count=_project_experience_count(db, project.id),
        github_link=_project_github_link(db, project.id),
    )


@router.patch(
    "/{project_id}",
    response_model=ProjectResponse,
    summary="Update an owned project",
)
async def update_project(
    project_id: str,
    payload: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> ProjectResponse:
    """Update project fields in SQLite and ensure its Hindsight bank stays aligned."""
    project = get_owned_project_or_404(db, project_id, current_user.id)
    update_data = payload.model_dump(exclude_unset=True)

    if "name" in update_data and update_data["name"] is not None:
        project.name = update_data["name"]
        project.slug = _generate_unique_slug(db, project.name, exclude_id=project.id)
    if "description" in update_data:
        project.description = update_data["description"]
    if "technologies" in update_data and update_data["technologies"] is not None:
        project.technologies = update_data["technologies"]
    if "repository_url" in update_data:
        project.repository_url = update_data["repository_url"]

    if not project.hindsight_bank_id:
        project.hindsight_bank_id = resolve_project_bank_id(project, current_user.id)

    db.add(project)
    db.commit()
    db.refresh(project)

    if "description" in update_data or not project.hindsight_bank_id:
        await hindsight_service.ensure_project_bank(project, current_user.id)

    return serialize_project(
        project,
        experience_count=_project_experience_count(db, project.id),
        github_link=_project_github_link(db, project.id),
    )


@router.post(
    "/{project_id}/sync-bank",
    response_model=ProjectResponse,
    summary="Idempotently provision or retry Hindsight bank creation for a project",
)
async def sync_project_bank(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> ProjectResponse:
    """Safely create or update the Hindsight memory bank for an owned project."""
    project = get_owned_project_or_404(db, project_id, current_user.id)
    bank_id = resolve_project_bank_id(project, current_user.id)
    if project.hindsight_bank_id != bank_id:
        project.hindsight_bank_id = bank_id
        db.add(project)
        db.commit()
        db.refresh(project)

    await hindsight_service.ensure_project_bank(project, current_user.id)
    return serialize_project(
        project,
        experience_count=_project_experience_count(db, project.id),
        github_link=_project_github_link(db, project.id),
    )


@router.delete(
    "/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an owned project and its engineering experiences",
)
async def delete_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> Response:
    """Delete a project from SQLite first, then clean up its Hindsight bank."""
    project = get_owned_project_or_404(db, project_id, current_user.id)
    bank_id = project.hindsight_bank_id

    has_synced_memories = db.scalar(
        select(EngineeringExperience.id).where(
            EngineeringExperience.project_id == project_id,
            (
                EngineeringExperience.hindsight_memory_id.is_not(None)
                | (EngineeringExperience.hindsight_sync_status == "synced")
            ),
        )
    )
    has_existing_jobs = False
    if bank_id:
        has_existing_jobs = (
            db.scalar(
                select(HindsightSyncJob.id).where(
                    (HindsightSyncJob.project_id == project_id)
                    | (HindsightSyncJob.bank_id == bank_id)
                )
            )
            is not None
        )

    coordinator = HindsightSyncCoordinator(hindsight_service=hindsight_service)
    bank_job_id: str | None = None
    if bank_id and (
        hindsight_service.is_enabled
        or has_synced_memories is not None
        or has_existing_jobs
    ):
        bank_job = coordinator.enqueue_delete_project_bank(
            db,
            owner_id=current_user.id,
            project_id=project_id,
            bank_id=bank_id,
        )
        db.flush()
        bank_job_id = bank_job.id

    db.execute(
        text("DELETE FROM code_chunks_fts WHERE project_id = :project_id"),
        {"project_id": project_id},
    )
    db.delete(project)
    db.commit()

    if bank_job_id is not None:
        await coordinator.process_job_now(db, bank_job_id, ignore_retry_schedule=True)

    return Response(status_code=status.HTTP_204_NO_CONTENT)
