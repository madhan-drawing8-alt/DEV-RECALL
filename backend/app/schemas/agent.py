"""Pydantic schemas for the Phase 4 AI Engineering Agent endpoints."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.dashboard import RecalledExperienceItem
from app.schemas.experience import ExperienceResponse, _clean_optional_text, _clean_technologies

RecommendedAction = Literal["REUSE", "ADAPT", "CREATE"]
ConfidenceLevel = Literal["high", "medium", "low", "none"]
AgentOutcomeStatus = Literal[
    "pending",
    "accepted",
    "modified",
    "rejected",
    "successfully_tested",
]
RecordedOutcomeStatus = Literal[
    "accepted",
    "modified",
    "rejected",
    "successfully_tested",
]


class AgentStatusResponse(BaseModel):
    """Non-secret runtime status of the AI Engineering Agent's LLM & Hindsight backends."""

    llm_enabled: bool
    llm_configured: bool
    llm_provider: str
    llm_model: str
    llm_status: Literal["ready", "unconfigured", "disabled"]
    missing_config: list[str] = Field(default_factory=list)
    hindsight_status: Literal["connected", "disabled", "degraded", "unreachable"]
    hindsight_version: str | None = None


class AgentAnalyzeRequest(BaseModel):
    """Developer problem submission sent to the AI Engineering Agent."""

    problem_statement: str = Field(..., min_length=5, max_length=6000)
    problem_context: str | None = Field(default=None, max_length=6000)
    project_id: str | None = Field(default=None, min_length=1, max_length=36)
    technologies: list[str] = Field(default_factory=list, max_length=25)
    recall_budget: Literal["low", "mid", "high"] | None = None
    recall_limit: int = Field(default=6, ge=1, le=15)
    include_code_context: bool = False
    allow_private_code_llm_disclosure: bool = False
    code_limit: int = Field(default=6, ge=1, le=12)

    @field_validator("problem_statement")
    @classmethod
    def validate_problem_statement(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise ValueError("Problem statement must be at least 5 characters.")
        return cleaned

    @field_validator("problem_context", "project_id")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @field_validator("technologies")
    @classmethod
    def normalize_technologies(cls, value: list[str]) -> list[str]:
        return _clean_technologies(value)


class ProblemUnderstanding(BaseModel):
    """Structured interpretation of the developer's engineering problem."""

    summary: str
    core_goal: str
    key_constraints: list[str] = Field(default_factory=list)
    search_query_used: str


class AgentEvidenceItem(BaseModel):
    """Evidence item explicitly grounded in an owned SQLite-hydrated experience."""

    experience_id: str
    experience_title: str
    project_name: str
    experience_type: str
    verification_status: str
    relevance: Literal["direct_match", "partial_match", "cautionary"]
    rationale: str


class AgentCodeChunkItem(BaseModel):
    """Indexed repository code chunk retrieved via SQLite FTS5 for dual retrieval."""

    chunk_id: str
    project_id: str
    project_name: str
    repository_full_name: str
    branch: str
    commit_sha: str | None = None
    file_path: str
    symbol_name: str | None = None
    chunk_type: str
    language: str | None = None
    start_line: int
    end_line: int
    content: str
    score: float = 0.0


class AgentCodeEvidenceItem(BaseModel):
    """Source-code citation strictly grounded in retrieved SQLite FTS5 chunks."""

    chunk_id: str
    project_id: str
    project_name: str
    repository_full_name: str
    branch: str
    file_path: str
    symbol_name: str | None = None
    start_line: int
    end_line: int
    relevance: Literal["direct_match", "context_match", "related_pattern"]
    rationale: str


class AgentRunResponse(BaseModel):
    """Complete structured output and outcome tracking for an agent analysis run."""

    id: str
    project_id: str | None = None
    project_name: str | None = None
    problem_statement: str
    problem_context: str | None = None
    technologies: list[str] = Field(default_factory=list)

    problem_understanding: ProblemUnderstanding
    recalled_experiences: list[RecalledExperienceItem] = Field(default_factory=list)
    no_relevant_memories: bool
    recall_status: Literal["ok", "disabled", "unavailable"]
    recall_error: str | None = None

    retrieved_code_chunks: list[AgentCodeChunkItem] = Field(default_factory=list)
    code_evidence: list[AgentCodeEvidenceItem] = Field(default_factory=list)
    code_retrieval_status: Literal[
        "disabled", "ok", "no_matches", "private_consent_required"
    ] = "disabled"
    code_retrieval_notice: str | None = None
    private_code_consented: bool = False

    recommended_action: RecommendedAction
    recommendation: str
    reasoning: str
    risks_and_limitations: list[str] = Field(default_factory=list)
    evidence: list[AgentEvidenceItem] = Field(default_factory=list)
    confidence: ConfidenceLevel
    confidence_reason: str

    llm_provider: str
    llm_model: str

    outcome_status: AgentOutcomeStatus
    outcome_notes: str | None = None
    outcome_recorded_at: datetime | None = None
    outcome_experience_id: str | None = None
    outcome_experience: ExperienceResponse | None = None

    created_at: datetime
    updated_at: datetime


class PaginatedAgentRunsResponse(BaseModel):
    """Paginated list of past AI agent runs owned by the authenticated user."""

    items: list[AgentRunResponse]
    total: int
    page: int
    page_size: int


class AgentOutcomeRequest(BaseModel):
    """Developer confirmation recording how an agent recommendation performed."""

    outcome_status: RecordedOutcomeStatus
    outcome_notes: str | None = Field(default=None, max_length=6000)
    save_to_memory: bool = True
    project_id: str | None = Field(default=None, min_length=1, max_length=36)
    target_experience_id: str | None = Field(default=None, min_length=1, max_length=36)
    experience_title: str | None = Field(default=None, max_length=255)

    @field_validator("outcome_notes", "project_id", "target_experience_id", "experience_title")
    @classmethod
    def clean_optional(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)
