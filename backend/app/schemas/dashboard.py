"""Pydantic schemas for database-backed search and dashboard statistics."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.experience import ExperienceResponse, ExperienceType
from app.schemas.project import ProjectResponse


class SearchResponse(BaseModel):
    """Paginated search results scoped to the authenticated user."""

    items: list[ExperienceResponse]
    total: int
    page: int
    page_size: int
    query: str


class RecalledExperienceItem(BaseModel):
    """Hydrated engineering experience matched via Hindsight semantic recall."""

    experience: ExperienceResponse
    matched_text: str
    score: float | None = None
    fact_type: str | None = None
    bank_id: str


class RecallSearchResponse(BaseModel):
    """Response for Hindsight-backed semantic recall hydrated from SQLite."""

    query: str
    hindsight_status: Literal["ok", "disabled", "unavailable"]
    error: str | None = None
    total: int
    items: list[RecalledExperienceItem]


class ExperienceTypeCounts(BaseModel):
    """Breakdown of engineering experiences by category."""

    implementation: int = 0
    bug: int = 0
    decision: int = 0
    limitation: int = 0
    solution: int = 0


class RecentExperienceSummary(BaseModel):
    """Compact summary of a recently added engineering experience."""

    id: str
    title: str
    experience_type: ExperienceType
    project_id: str
    project_name: str
    verification_status: str
    technologies: list[str]
    created_at: datetime
    updated_at: datetime


class MemorySyncStats(BaseModel):
    """Safe user-scoped Hindsight synchronization observability counters."""

    synced_count: int = 0
    pending_count: int = 0
    failed_count: int = 0
    pending_cleanup_count: int = 0
    last_synced_at: datetime | None = None


class DashboardStatsResponse(BaseModel):
    """Live Phase 2 dashboard statistics for the authenticated user."""

    total_projects: int
    total_experiences: int
    experiences_by_type: ExperienceTypeCounts
    recent_experiences: list[RecentExperienceSummary]
    recent_projects: list[ProjectResponse]
    memory_sync: MemorySyncStats = MemorySyncStats()
