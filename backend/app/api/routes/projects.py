"""User-scoped project CRUD routes."""

import re
import uuid

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.serializers import get_owned_project_or_404, serialize_project
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.experience import EngineeringExperience
from app.models.project import Project
from app.models.user import User
from app.schemas.project import (
    PaginatedProjectsResponse,
    ProjectCreate,
    ProjectResponse,
    ProjectUpdate,
)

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

    counts = _experience_counts_by_project(db, [p.id for p in projects])
    items = [serialize_project(p, counts.get(p.id, 0)) for p in projects]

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
    summary="Create a new project for the authenticated user",
)
def create_project(
    payload: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Create a project owned by the current user."""
    project = Project(
        name=payload.name,
        slug=_generate_unique_slug(db, payload.name),
        description=payload.description,
        technologies=payload.technologies,
        repository_url=payload.repository_url,
        status="active",
        owner_id=current_user.id,
    )
    db.add(project)
    db.commit()
    db.refresh(project)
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
    count = (
        db.scalar(
            select(func.count())
            .select_from(EngineeringExperience)
            .where(EngineeringExperience.project_id == project.id)
        )
        or 0
    )
    return serialize_project(project, experience_count=count)


@router.patch(
    "/{project_id}",
    response_model=ProjectResponse,
    summary="Update an owned project",
)
def update_project(
    project_id: str,
    payload: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectResponse:
    """Update fields on a project owned by the authenticated user."""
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

    db.add(project)
    db.commit()
    db.refresh(project)

    count = (
        db.scalar(
            select(func.count())
            .select_from(EngineeringExperience)
            .where(EngineeringExperience.project_id == project.id)
        )
        or 0
    )
    return serialize_project(project, experience_count=count)


@router.delete(
    "/{project_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an owned project and its engineering experiences",
)
def delete_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Delete a project owned by the authenticated user."""
    project = get_owned_project_or_404(db, project_id, current_user.id)
    db.delete(project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
