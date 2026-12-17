"""SQLite keyword search and Hindsight semantic recall routes."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_hindsight_service
from app.api.serializers import get_owned_project_or_404, serialize_experience
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.experience import EngineeringExperience
from app.models.project import Project
from app.models.user import User
from app.schemas.dashboard import (
    RecalledExperienceItem,
    RecallSearchResponse,
    SearchResponse,
)
from app.schemas.experience import ExperienceType
from app.services.hindsight import HindsightService, resolve_project_bank_id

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


@router.get(
    "/recall",
    response_model=RecallSearchResponse,
    summary="Semantic recall via Hindsight hydrated from authorized SQLite records",
)
async def recall_experiences(
    q: str = Query(..., min_length=1, max_length=200),
    experience_type: ExperienceType | None = Query(default=None),
    project_id: str | None = Query(default=None),
    technology: str | None = Query(default=None, max_length=60),
    budget: Literal["low", "mid", "high"] | None = Query(default=None),
    limit: int = Query(default=10, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> RecallSearchResponse:
    """Recall relevant memories from Hindsight and hydrate strictly owned SQLite rows."""
    query_text = q.strip()
    if not query_text:
        return RecallSearchResponse(
            query="",
            hindsight_status="ok" if hindsight_service.is_enabled else "disabled",
            total=0,
            items=[],
        )

    if project_id:
        project = get_owned_project_or_404(db, project_id, current_user.id)
        bank_ids = [resolve_project_bank_id(project, current_user.id)]
    else:
        synced_projects = db.scalars(
            select(Project)
            .join(
                EngineeringExperience,
                EngineeringExperience.project_id == Project.id,
            )
            .where(
                Project.owner_id == current_user.id,
                EngineeringExperience.hindsight_sync_status == "synced",
            )
            .distinct()
        ).all()
        bank_ids = [
            resolve_project_bank_id(proj, current_user.id) for proj in synced_projects
        ]

    if hindsight_service.is_enabled and not bank_ids:
        health = await hindsight_service.check_health()
        if health.status == "unreachable":
            return RecallSearchResponse(
                query=query_text,
                hindsight_status="unavailable",
                error=health.error,
                total=0,
                items=[],
            )

    recall_res = await hindsight_service.recall_memories(
        owner_id=current_user.id,
        bank_ids=bank_ids,
        query=query_text,
        project_id=project_id,
        experience_type=experience_type,
        technology=technology,
        budget=budget,
    )

    if recall_res.disabled:
        return RecallSearchResponse(
            query=query_text,
            hindsight_status="disabled",
            error=recall_res.error,
            total=0,
            items=[],
        )

    if not recall_res.success:
        return RecallSearchResponse(
            query=query_text,
            hindsight_status="unavailable",
            error=recall_res.error,
            total=0,
            items=[],
        )

    candidate_ids = [
        item.experience_id for item in recall_res.items if item.experience_id
    ]
    if not candidate_ids:
        return RecallSearchResponse(
            query=query_text,
            hindsight_status="ok",
            error=recall_res.error,
            total=0,
            items=[],
        )

    hydrate_conditions = [
        Project.owner_id == current_user.id,
        EngineeringExperience.id.in_(set(candidate_ids)),
    ]
    if project_id:
        hydrate_conditions.append(EngineeringExperience.project_id == project_id)
    if experience_type:
        hydrate_conditions.append(EngineeringExperience.category == experience_type)

    hydrated_rows = db.execute(
        select(EngineeringExperience, Project.name)
        .join(Project, EngineeringExperience.project_id == Project.id)
        .where(*hydrate_conditions)
    ).all()
    hydrated_by_id = {
        exp.id: serialize_experience(exp, proj_name)
        for exp, proj_name in hydrated_rows
    }

    tech_lower = technology.strip().lower() if technology and technology.strip() else None
    seen_exp_ids: set[str] = set()
    hydrated_items: list[RecalledExperienceItem] = []

    for mem in recall_res.items:
        if not mem.experience_id or mem.experience_id in seen_exp_ids:
            continue
        exp_dto = hydrated_by_id.get(mem.experience_id)
        if exp_dto is None:
            continue
        if tech_lower and not any(
            t.lower() == tech_lower for t in exp_dto.technologies
        ):
            continue
        seen_exp_ids.add(mem.experience_id)
        hydrated_items.append(
            RecalledExperienceItem(
                experience=exp_dto,
                matched_text=mem.text,
                score=mem.score,
                fact_type=mem.fact_type,
                bank_id=mem.bank_id,
            )
        )
        if len(hydrated_items) >= limit:
            break

    return RecallSearchResponse(
        query=query_text,
        hindsight_status="ok",
        error=recall_res.error,
        total=len(hydrated_items),
        items=hydrated_items,
    )
