"""Pydantic schemas for Phase 6 (2K.3A) Ingestion Candidates & Approval Lifecycle."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.experience import (
    ExperienceResponse,
    ExperienceType,
    _clean_optional_text,
    _clean_technologies,
)

IngestionSourceType = Literal[
    "manual_notes",
    "github_pr",
    "agent_capture",
    "document_upload",
]
IngestionCandidateStatus = Literal["pending_review", "approved", "rejected", "failed"]
NormalizationConfidence = Literal["high", "medium", "low"]


class DocumentProvenance(BaseModel):
    """Non-secret document provenance and extraction metrics for uploaded files."""

    document_id: str
    original_filename: str
    document_type: Literal["md", "txt", "pdf"]
    mime_type: str
    size_bytes: int
    document_sha256: str
    content_hash: str
    extracted_chars: int
    truncated: bool = False
    page_count: int | None = None
    uploaded_at: datetime


class NormalizedExperienceDraft(BaseModel):
    """Strict schema validated against AI-extracted or developer-edited draft content."""

    title: str = Field(..., min_length=3, max_length=255)
    experience_type: ExperienceType
    description: str = Field(..., min_length=10, max_length=10000)
    problem_context: str | None = Field(default=None, max_length=10000)
    implementation_details: str | None = Field(default=None, max_length=15000)
    technologies: list[str] = Field(default_factory=list, max_length=25)
    resolution: str | None = Field(default=None, max_length=10000)
    confidence: NormalizationConfidence = "medium"

    @field_validator("title", "description")
    @classmethod
    def strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be empty.")
        return cleaned

    @field_validator("experience_type", mode="before")
    @classmethod
    def normalize_experience_type(cls, value: str) -> str:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("confidence", mode="before")
    @classmethod
    def normalize_confidence(cls, value: str | None) -> str:
        if isinstance(value, str) and value.strip().lower() in {"high", "medium", "low"}:
            return value.strip().lower()
        return "medium"

    @field_validator("problem_context", "implementation_details", "resolution")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("technologies")
    @classmethod
    def clean_techs(cls, value: list[str] | None) -> list[str]:
        return _clean_technologies(value)


class IngestionCandidateCreate(BaseModel):
    """Request body to submit raw notes, an agent capture, or a GitHub PR as a candidate."""

    source_type: IngestionSourceType = "manual_notes"
    raw_content: str | None = Field(default=None, max_length=50000)
    title: str | None = Field(default=None, max_length=255)
    source_ref: str | None = Field(default=None, max_length=255)
    source_url: str | None = Field(default=None, max_length=500)
    external_id: str | None = Field(default=None, max_length=255)

    # AI normalization controls
    normalize_with_ai: bool = True
    draft: NormalizedExperienceDraft | None = None

    # Optional GitHub PR source parameters (when source_type == "github_pr")
    pr_number: int | None = Field(default=None, ge=1)
    include_pr_diffs: bool = True
    allow_private_code_llm_disclosure: bool = False

    # Optional Agent Run provenance (when source_type == "agent_capture")
    agent_run_id: str | None = Field(default=None, min_length=1, max_length=36)

    @field_validator("raw_content", "title", "source_ref", "source_url", "external_id", "agent_run_id")
    @classmethod
    def clean_optional_fields(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class IngestionCandidateUpdate(BaseModel):
    """Partial update of normalized draft fields while a candidate awaits review."""

    title: str | None = Field(default=None, min_length=3, max_length=255)
    experience_type: ExperienceType | None = None
    description: str | None = Field(default=None, min_length=10, max_length=10000)
    problem_context: str | None = Field(default=None, max_length=10000)
    implementation_details: str | None = Field(default=None, max_length=15000)
    technologies: list[str] | None = Field(default=None, max_length=25)
    resolution: str | None = Field(default=None, max_length=10000)
    confidence: NormalizationConfidence | None = None
    review_notes: str | None = Field(default=None, max_length=4000)

    @field_validator("title", "description")
    @classmethod
    def require_non_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be empty.")
        return cleaned

    @field_validator("problem_context", "implementation_details", "resolution", "review_notes")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("technologies")
    @classmethod
    def clean_techs(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        return _clean_technologies(value)


class IngestionApproveRequest(BaseModel):
    """Optional review notes passed when approving a pending candidate."""

    review_notes: str | None = Field(default=None, max_length=4000)

    @field_validator("review_notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class IngestionRejectRequest(BaseModel):
    """Optional rejection reason recorded alongside candidate rejection."""

    review_notes: str | None = Field(default=None, max_length=4000)

    @field_validator("review_notes")
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class DuplicateWarning(BaseModel):
    """Non-destructive warning pointing to an existing duplicate candidate or experience."""

    has_duplicate: bool = False
    match_reason: Literal["content_hash", "external_id"] | None = None
    existing_candidate_id: str | None = None
    existing_candidate_status: str | None = None
    existing_experience_id: str | None = None
    existing_experience_title: str | None = None
    message: str | None = None


class IngestionCandidateResponse(BaseModel):
    """Serialized ingestion candidate with sanitized source, normalized draft, and provenance."""

    id: str
    project_id: str
    project_name: str
    author_id: str
    source_type: IngestionSourceType | str
    source_ref: str | None = None
    source_url: str | None = None
    external_id: str | None = None
    title: str | None = None
    raw_content: str
    normalized_payload: NormalizedExperienceDraft | None = None
    content_hash: str
    status: IngestionCandidateStatus | str
    confidence: NormalizationConfidence | str | None = None
    normalization_error: str | None = None
    review_notes: str | None = None
    approved_experience_id: str | None = None
    reviewed_at: datetime | None = None
    document_metadata: DocumentProvenance | None = None
    duplicate_warning: DuplicateWarning = Field(default_factory=DuplicateWarning)
    created_at: datetime
    updated_at: datetime


class PaginatedIngestionCandidatesResponse(BaseModel):
    """Paginated list of project-scoped ingestion candidates."""

    items: list[IngestionCandidateResponse]
    total: int
    page: int
    page_size: int


class IngestionApproveResponse(BaseModel):
    """Result of approving an ingestion candidate into EngineeringExperience."""

    candidate: IngestionCandidateResponse
    experience: ExperienceResponse
    already_approved: bool = False
