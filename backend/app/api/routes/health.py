"""Health check route."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.deps import get_hindsight_service
from app.core.config import Settings, get_settings
from app.db.session import check_db_connection, get_db
from app.schemas.health import HealthResponse
from app.services.hindsight import HindsightService

router = APIRouter(tags=["health"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Check API, SQLite database, and Hindsight memory service health",
)
async def get_health(
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
) -> HealthResponse:
    """Return service health; Hindsight outages never degrade core API/SQLite health."""
    try:
        check_db_connection(db)
        db_status = "connected"
        overall_status = "ok"
    except SQLAlchemyError:
        db_status = "error"
        overall_status = "degraded"
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    hindsight_health = await hindsight_service.check_health()

    return HealthResponse(
        status=overall_status,
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.environment,
        database=db_status,
        hindsight=hindsight_health.status,
        hindsight_version=hindsight_health.api_version,
        demo_mode=settings.demo_mode,
        timestamp=datetime.now(timezone.utc),
    )
