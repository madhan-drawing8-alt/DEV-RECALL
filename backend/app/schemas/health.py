"""Schemas for health check and system overview endpoints."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Response payload for GET /api/health."""

    status: Literal["ok", "degraded"]
    service: str
    version: str
    environment: str
    database: Literal["connected", "error"]
    hindsight: Literal["connected", "disabled", "degraded", "unreachable"] = "disabled"
    hindsight_version: str | None = None
    demo_mode: bool = False
    timestamp: datetime


class DatabaseCounts(BaseModel):
    """Actual row counts queried from the SQLite database."""

    users: int
    projects: int
    engineering_experiences: int


class SystemOverviewResponse(BaseModel):
    """Phase 1 system status overview backed by live database counts."""

    service: str
    version: str
    phase: str
    database_dialect: str
    counts: DatabaseCounts
    timestamp: datetime
