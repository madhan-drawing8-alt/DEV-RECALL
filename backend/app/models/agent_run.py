"""AgentRun ORM model storing AI problem analysis runs and developer outcomes."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import Boolean, DateTime, ForeignKey, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models.experience import EngineeringExperience
    from app.models.project import Project
    from app.models.user import User


class AgentRun(Base, TimestampMixin):
    """Persists an AI engineering problem analysis and developer outcome feedback."""

    __tablename__ = "agent_runs"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    owner_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    project_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("projects.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    problem_statement: Mapped[str] = mapped_column(Text, nullable=False)
    problem_context: Mapped[str | None] = mapped_column(Text, nullable=True)
    technologies: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)

    problem_understanding_json: Mapped[dict[str, Any]] = mapped_column(
        JSON, nullable=False
    )
    recalled_experience_ids: Mapped[list[str]] = mapped_column(
        JSON, default=list, nullable=False
    )
    recall_status: Mapped[str] = mapped_column(
        String(32), default="ok", nullable=False
    )
    recall_error: Mapped[str | None] = mapped_column(Text, nullable=True)

    retrieved_code_chunks_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, nullable=False
    )
    code_evidence_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, nullable=False
    )
    code_retrieval_status: Mapped[str] = mapped_column(
        String(32), default="disabled", nullable=False
    )
    code_retrieval_notice: Mapped[str | None] = mapped_column(Text, nullable=True)
    private_code_consented: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    recommended_action: Mapped[str] = mapped_column(String(20), nullable=False)
    recommendation: Mapped[str] = mapped_column(Text, nullable=False)
    reasoning: Mapped[str] = mapped_column(Text, nullable=False)
    risks_and_limitations: Mapped[list[str]] = mapped_column(
        JSON, default=list, nullable=False
    )
    evidence_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, nullable=False
    )
    confidence: Mapped[str] = mapped_column(String(20), nullable=False)
    confidence_reason: Mapped[str] = mapped_column(Text, nullable=False)

    llm_provider: Mapped[str] = mapped_column(String(64), nullable=False)
    llm_model: Mapped[str] = mapped_column(String(128), nullable=False)

    outcome_status: Mapped[str] = mapped_column(
        String(32),
        default="pending",
        nullable=False,
        index=True,
    )
    outcome_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    outcome_recorded_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    outcome_experience_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("engineering_experiences.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    owner: Mapped["User"] = relationship()
    project: Mapped["Project | None"] = relationship()
    outcome_experience: Mapped["EngineeringExperience | None"] = relationship()
