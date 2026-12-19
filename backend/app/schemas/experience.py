"""Pydantic schemas for engineering experience CRUD endpoints."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

ExperienceType = Literal[
    "implementation",
    "bug",
    "decision",
    "limitation",
    "solution",
]
VerificationStatus = Literal["unverified", "verified", "deprecated"]


def _clean_technologies(values: list[str] | None) -> list[str]:
    if not values:
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in values:
        trimmed = item.strip()
        if not trimmed:
            continue
        key = trimmed.lower()
        if key not in seen:
            seen.add(key)
            cleaned.append(trimmed[:60])
    return cleaned


def _clean_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class ExperienceCreate(BaseModel):
    """Request body for recording a new engineering experience."""

    project_id: str = Field(..., min_length=1, max_length=36)
    title: str = Field(..., min_length=1, max_length=255)
    experience_type: ExperienceType
    description: str = Field(..., min_length=1, max_length=10000)
    problem_context: str | None = Field(default=None, max_length=10000)
    implementation_details: str | None = Field(default=None, max_length=15000)
    technologies: list[str] = Field(default_factory=list, max_length=30)
    verification_status: VerificationStatus = "unverified"
    resolution: str | None = Field(default=None, max_length=10000)
    source_ref: str | None = Field(default=None, max_length=255)

    @field_validator("project_id", "title", "description")
    @classmethod
    def require_non_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be empty.")
        return cleaned

    @field_validator("problem_context", "implementation_details", "resolution", "source_ref")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("technologies")
    @classmethod
    def normalize_technologies(cls, value: list[str]) -> list[str]:
        return _clean_technologies(value)


class ExperienceUpdate(BaseModel):
    """Request body for updating an existing engineering experience."""

    project_id: str | None = Field(default=None, min_length=1, max_length=36)
    title: str | None = Field(default=None, min_length=1, max_length=255)
    experience_type: ExperienceType | None = None
    description: str | None = Field(default=None, min_length=1, max_length=10000)
    problem_context: str | None = Field(default=None, max_length=10000)
    implementation_details: str | None = Field(default=None, max_length=15000)
    technologies: list[str] | None = Field(default=None, max_length=30)
    verification_status: VerificationStatus | None = None
    resolution: str | None = Field(default=None, max_length=10000)
    source_ref: str | None = Field(default=None, max_length=255)

    @field_validator("project_id", "title", "description")
    @classmethod
    def require_non_blank_when_set(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be empty.")
        return cleaned

    @field_validator("problem_context", "implementation_details", "resolution", "source_ref")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("technologies")
    @classmethod
    def normalize_technologies(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return _clean_technologies(value)


class ExperienceResponse(BaseModel):
    """Serialized engineering experience record."""

    id: str
    project_id: str
    project_name: str
    author_id: str | None
    title: str
    experience_type: ExperienceType
    description: str
    problem_context: str | None
    implementation_details: str | None
    technologies: list[str]
    verification_status: VerificationStatus
    resolution: str | None
    source_type: str = "manual"
    source_ref: str | None
    source_url: str | None = None
    external_id: str | None = None
    content_hash: str | None = None
    hindsight_memory_id: str | None = None
    hindsight_synced_at: datetime | None = None
    hindsight_sync_status: str = "pending"
    hindsight_sync_error: str | None = None
    sync_revision: int = 1
    created_at: datetime
    updated_at: datetime


class PaginatedExperiencesResponse(BaseModel):
    """Paginated list of engineering experiences."""

    items: list[ExperienceResponse]
    total: int
    page: int
    page_size: int


class BatchSyncResponse(BaseModel):
    """Summary of retrying Hindsight sync across pending or failed experiences."""

    attempted: int
    synced: int
    failed: int
    disabled: bool
    items: list[ExperienceResponse]
