"""Pydantic schemas for Milestone 6 Read-Only Pull Request Intelligence."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.agent import AgentCodeChunkItem, AgentCodeEvidenceItem, AgentEvidenceItem
from app.schemas.dashboard import RecalledExperienceItem


class PullRequestSummary(BaseModel):
    """Read-only summary item for a GitHub pull request."""

    number: int
    title: str
    state: Literal["open", "closed"] | str
    draft: bool = False
    author_login: str
    head_ref: str
    base_ref: str
    html_url: str
    created_at: datetime | None = None
    updated_at: datetime | None = None
    merged_at: datetime | None = None
    body_preview: str | None = None
    is_demo_fixture: bool = False


class PullRequestListResponse(BaseModel):
    """Paginated read-only pull requests list with permission check indicator."""

    project_id: str
    full_name: str
    state_filter: str
    items: list[PullRequestSummary] = Field(default_factory=list)
    page: int = 1
    page_size: int = 20
    is_demo_fixture: bool = False
    data_source: Literal["github_api", "synthetic_demo_fixture"] = "github_api"
    fixture_notice: str | None = None


class PullRequestChangedFile(BaseModel):
    """Changed file metadata and sanitized patch excerpt inside a pull request."""

    filename: str
    status: str
    additions: int = 0
    deletions: int = 0
    changes: int = 0
    patch_preview: str | None = None
    patch_redacted_reason: str | None = None


class PullRequestDetailResponse(BaseModel):
    """Read-only pull request metadata, description, and changed files."""

    project_id: str
    full_name: str
    is_private: bool
    number: int
    title: str
    state: str
    draft: bool = False
    author_login: str
    head_ref: str
    base_ref: str
    html_url: str
    body: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    merged_at: datetime | None = None
    additions: int = 0
    deletions: int = 0
    changed_files_count: int = 0
    changed_files: list[PullRequestChangedFile] = Field(default_factory=list)
    is_demo_fixture: bool = False
    data_source: Literal["github_api", "synthetic_demo_fixture"] = "github_api"
    fixture_notice: str | None = None


class PullRequestAnalyzeRequest(BaseModel):
    """Options to run read-only PR Intelligence using Hindsight + Indexed Code + LLM."""

    recall_budget: Literal["low", "mid", "high"] | None = None
    recall_limit: int = Field(default=6, ge=1, le=12)
    code_limit: int = Field(default=6, ge=1, le=12)
    allow_private_code_llm_disclosure: bool = False


class PullRequestRiskItem(BaseModel):
    """Highlighted historical or implementation risk grounded in evidence."""

    title: str
    severity: Literal["high", "medium", "low"] = "medium"
    description: str
    related_experience_id: str | None = None
    related_file_path: str | None = None


class PullRequestSuggestionItem(BaseModel):
    """Developer-reviewed advisory suggestion backed by memories or indexed code."""

    title: str
    suggestion: str
    rationale: str
    evidence_type: Literal["hindsight_memory", "indexed_code", "dual", "pr_diff_only"]
    file_path: str | None = None
    experience_id: str | None = None
    chunk_id: str | None = None


class PullRequestAnalyzeResponse(BaseModel):
    """Complete read-only Pull Request Intelligence report (never posts to GitHub)."""

    project_id: str
    project_name: str
    full_name: str
    is_private: bool
    pull_request: PullRequestDetailResponse

    summary: str
    change_focus: list[str] = Field(default_factory=list)
    historical_risks: list[PullRequestRiskItem] = Field(default_factory=list)
    suggestions: list[PullRequestSuggestionItem] = Field(default_factory=list)

    recalled_experiences: list[RecalledExperienceItem] = Field(default_factory=list)
    memory_evidence: list[AgentEvidenceItem] = Field(default_factory=list)
    recall_status: Literal["ok", "disabled", "unavailable"]
    recall_error: str | None = None

    retrieved_code_chunks: list[AgentCodeChunkItem] = Field(default_factory=list)
    code_evidence: list[AgentCodeEvidenceItem] = Field(default_factory=list)
    code_retrieval_status: Literal[
        "disabled", "ok", "no_matches", "private_consent_required"
    ]
    code_retrieval_notice: str | None = None
    private_code_consented: bool = False

    llm_provider: str
    llm_model: str
    is_demo_fixture: bool = False
    data_source: Literal["github_api", "synthetic_demo_fixture"] = "github_api"
    fixture_notice: str | None = None
    read_only_notice: str = (
        "Read-only PR intelligence: DEVRECALL never posts comments, submits reviews, "
        "or modifies pull requests on GitHub."
    )
