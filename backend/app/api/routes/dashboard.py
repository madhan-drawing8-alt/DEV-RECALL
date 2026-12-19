"""Dashboard statistics route returning live user-scoped SQLite metrics."""

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.serializers import serialize_project
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.experience import EngineeringExperience
from app.models.hindsight_sync_job import HindsightSyncJob
from app.models.project import Project
from app.models.user import User
from app.schemas.dashboard import (
    DashboardStatsResponse,
    ExperienceTypeCounts,
    MemorySyncStats,
    RecentExperienceSummary,
)
from app.services.hindsight_sync import CLEANUP_OPERATION_TYPES

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get(
    "",
    response_model=DashboardStatsResponse,
    summary="Get live Phase 2 dashboard statistics for the authenticated user",
)
def get_dashboard_stats(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardStatsResponse:
    """Aggregate project and engineering experience counts and recent activity."""
    total_projects = (
        db.scalar(
            select(func.count())
            .select_from(Project)
            .where(Project.owner_id == current_user.id)
        )
        or 0
    )

    total_experiences = (
        db.scalar(
            select(func.count())
            .select_from(EngineeringExperience)
            .join(Project, EngineeringExperience.project_id == Project.id)
            .where(Project.owner_id == current_user.id)
        )
        or 0
    )

    grouped_types = db.execute(
        select(
            EngineeringExperience.category,
            func.count(EngineeringExperience.id),
        )
        .join(Project, EngineeringExperience.project_id == Project.id)
        .where(Project.owner_id == current_user.id)
        .group_by(EngineeringExperience.category)
    ).all()

    type_counts_map = {
        "implementation": 0,
        "bug": 0,
        "decision": 0,
        "limitation": 0,
        "solution": 0,
    }
    for category, count in grouped_types:
        if category in type_counts_map:
            type_counts_map[category] = count

    recent_exp_rows = db.execute(
        select(EngineeringExperience, Project.name)
        .join(Project, EngineeringExperience.project_id == Project.id)
        .where(Project.owner_id == current_user.id)
        .order_by(EngineeringExperience.created_at.desc())
        .limit(5)
    ).all()

    recent_experiences = [
        RecentExperienceSummary(
            id=exp.id,
            title=exp.title,
            experience_type=exp.category,  # type: ignore[arg-type]
            project_id=exp.project_id,
            project_name=proj_name,
            verification_status=exp.verification_status,
            technologies=list(exp.tags or []),
            created_at=exp.created_at,
            updated_at=exp.updated_at,
        )
        for exp, proj_name in recent_exp_rows
    ]

    recent_proj_rows = db.scalars(
        select(Project)
        .where(Project.owner_id == current_user.id)
        .order_by(Project.created_at.desc())
        .limit(5)
    ).all()

    project_ids = [p.id for p in recent_proj_rows]
    project_exp_counts: dict[str, int] = {}
    if project_ids:
        count_rows = db.execute(
            select(
                EngineeringExperience.project_id,
                func.count(EngineeringExperience.id),
            )
            .where(EngineeringExperience.project_id.in_(project_ids))
            .group_by(EngineeringExperience.project_id)
        ).all()
        project_exp_counts = {pid: cnt for pid, cnt in count_rows}

    recent_projects = [
        serialize_project(p, project_exp_counts.get(p.id, 0))
        for p in recent_proj_rows
    ]

    sync_status_rows = db.execute(
        select(
            EngineeringExperience.hindsight_sync_status,
            func.count(EngineeringExperience.id),
        )
        .join(Project, EngineeringExperience.project_id == Project.id)
        .where(Project.owner_id == current_user.id)
        .group_by(EngineeringExperience.hindsight_sync_status)
    ).all()
    sync_counts = {status_key: cnt for status_key, cnt in sync_status_rows}

    pending_cleanup_count = (
        db.scalar(
            select(func.count())
            .select_from(HindsightSyncJob)
            .where(
                HindsightSyncJob.owner_id == current_user.id,
                HindsightSyncJob.operation_type.in_(CLEANUP_OPERATION_TYPES),
                HindsightSyncJob.status.in_(["pending", "processing", "failed"]),
            )
        )
        or 0
    )

    last_synced_at = db.scalar(
        select(func.max(EngineeringExperience.hindsight_synced_at))
        .join(Project, EngineeringExperience.project_id == Project.id)
        .where(
            Project.owner_id == current_user.id,
            EngineeringExperience.hindsight_sync_status == "synced",
        )
    )

    return DashboardStatsResponse(
        total_projects=total_projects,
        total_experiences=total_experiences,
        experiences_by_type=ExperienceTypeCounts(**type_counts_map),
        memory_sync=MemorySyncStats(
            synced_count=sync_counts.get("synced", 0),
            pending_count=sync_counts.get("pending", 0),
            failed_count=sync_counts.get("failed", 0),
            pending_cleanup_count=pending_cleanup_count,
            last_synced_at=last_synced_at,
        ),
        recent_experiences=recent_experiences,
        recent_projects=recent_projects,
    )
