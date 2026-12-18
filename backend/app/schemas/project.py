"""Pydantic schemas for project CRUD endpoints."""

from datetime import datetime
from urllib.parse import urlparse

from pydantic import BaseModel, Field, field_validator

from app.schemas.github import ProjectGitHubLinkResponse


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


def _validate_repo_url(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Repository URL must be a valid http:// or https:// URL.")
    return cleaned


class ProjectCreate(BaseModel):
    """Request body for creating a project."""

    name: str = Field(..., min_length=1, max_length=150)
    description: str | None = Field(default=None, max_length=4000)
    technologies: list[str] = Field(default_factory=list, max_length=30)
    repository_url: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Project name cannot be empty.")
        return cleaned

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("technologies")
    @classmethod
    def normalize_technologies(cls, value: list[str]) -> list[str]:
        return _clean_technologies(value)

    @field_validator("repository_url")
    @classmethod
    def validate_repository_url(cls, value: str | None) -> str | None:
        return _validate_repo_url(value)


class ProjectUpdate(BaseModel):
    """Request body for updating an existing project."""

    name: str | None = Field(default=None, min_length=1, max_length=150)
    description: str | None = Field(default=None, max_length=4000)
    technologies: list[str] | None = Field(default=None, max_length=30)
    repository_url: str | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Project name cannot be empty.")
        return cleaned

    @field_validator("description")
    @classmethod
    def clean_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("technologies")
    @classmethod
    def normalize_technologies(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return _clean_technologies(value)

    @field_validator("repository_url")
    @classmethod
    def validate_repository_url(cls, value: str | None) -> str | None:
        return _validate_repo_url(value)


class ProjectResponse(BaseModel):
    """Serialized project record."""

    id: str
    name: str
    slug: str
    description: str | None
    technologies: list[str]
    repository_url: str | None
    status: str
    owner_id: str | None
    hindsight_bank_id: str | None = None
    github_link: ProjectGitHubLinkResponse | None = None
    experience_count: int = 0
    created_at: datetime
    updated_at: datetime


class PaginatedProjectsResponse(BaseModel):
    """Paginated list of user-owned projects."""

    items: list[ProjectResponse]
    total: int
    page: int
    page_size: int
