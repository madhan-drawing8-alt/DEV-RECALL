"""Pydantic schemas for database-backed search and dashboard statistics."""

from datetime import datetime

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


class DashboardStatsResponse(BaseModel):
    """Live Phase 2 dashboard statistics for the authenticated user."""

    total_projects: int
    total_experiences: int
    experiences_by_type: ExperienceTypeCounts
    recent_experiences: list[RecentExperienceSummary]
    recent_projects: list[ProjectResponse]
