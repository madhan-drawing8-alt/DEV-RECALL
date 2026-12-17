"""Database-backed keyword search route scoped to the authenticated user."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from app.api.serializers import serialize_experience
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.experience import EngineeringExperience
from app.models.project import Project
from app.models.user import User
from app.schemas.experience import ExperienceType
from app.schemas.dashboard import SearchResponse

router = APIRouter(prefix="/search", tags=["search"])


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get(
    "",
    response_model=SearchResponse,
    summary="Search authenticated user's engineering experiences in SQLite",
)
def search_experiences(
    q: str = Query(default="", max_length=200),
    experience_type: ExperienceType | None = Query(default=None),
    project_id: str | None = Query(default=None),
    technology: str | None = Query(default=None, max_length=60),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SearchResponse:
    """Perform keyword SQL search across title, description, context, technologies, and type."""
    query_text = q.strip()
    tech_filter = technology.strip() if technology else None

    conditions = [Project.owner_id == current_user.id]

    if project_id:
        conditions.append(EngineeringExperience.project_id == project_id)
    if experience_type:
        conditions.append(EngineeringExperience.category == experience_type)

    if tech_filter:
        escaped_tech = f"%{_escape_like(tech_filter.lower())}%"
        conditions.append(
            func.lower(
                func.coalesce(cast(EngineeringExperience.tags, String), "")
            ).like(escaped_tech, escape="\\")
        )

    if query_text:
        escaped = f"%{_escape_like(query_text.lower())}%"
        conditions.append(
            or_(
                func.lower(EngineeringExperience.title).like(escaped, escape="\\"),
                func.lower(EngineeringExperience.summary).like(escaped, escape="\\"),
                func.lower(
                    func.coalesce(EngineeringExperience.problem_context, "")
                ).like(escaped, escape="\\"),
                func.lower(
                    func.coalesce(EngineeringExperience.implementation_details, "")
                ).like(escaped, escape="\\"),
                func.lower(EngineeringExperience.category).like(escaped, escape="\\"),
                func.lower(
                    func.coalesce(cast(EngineeringExperience.tags, String), "")
                ).like(escaped, escape="\\"),
            )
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
    return SearchResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        query=query_text,
    )
