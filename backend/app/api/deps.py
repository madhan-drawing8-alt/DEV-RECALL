"""FastAPI dependency helpers for shared services."""

from fastapi import Request

from app.core.config import get_settings
from app.services.hindsight import HindsightService


def get_hindsight_service(request: Request) -> HindsightService:
    """Return the application-scoped HindsightService instance."""
    service = getattr(request.app.state, "hindsight_service", None)
    if service is None:
        service = HindsightService(settings=get_settings())
        request.app.state.hindsight_service = service
    return service
