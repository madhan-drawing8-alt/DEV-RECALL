"""System overview route returning live SQLite metadata and record counts."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import engine, get_db
from app.models import EngineeringExperience, Project, User
from app.schemas.health import DatabaseCounts, SystemOverviewResponse

router = APIRouter(prefix="/system", tags=["system"])


@router.get(
    "/overview",
    response_model=SystemOverviewResponse,
    summary="Get live Phase 1 database counts and runtime metadata",
)
def get_system_overview(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SystemOverviewResponse:
    """Query actual row counts from SQLite for dashboard foundation telemetry."""
    users_count = db.scalar(select(func.count()).select_from(User)) or 0
    projects_count = db.scalar(select(func.count()).select_from(Project)) or 0
    experiences_count = (
        db.scalar(select(func.count()).select_from(EngineeringExperience)) or 0
    )

    return SystemOverviewResponse(
        service=settings.app_name,
        version=settings.app_version,
        phase="Phase 1: Foundation",
        database_dialect=engine.dialect.name,
        counts=DatabaseCounts(
            users=users_count,
            projects=projects_count,
            engineering_experiences=experiences_count,
        ),
        timestamp=datetime.now(timezone.utc),
    )
