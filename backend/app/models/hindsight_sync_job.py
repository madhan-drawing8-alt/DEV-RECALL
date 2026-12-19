"""SQLite persistent outbox & tombstone queue for reliable Hindsight synchronization."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class HindsightSyncJob(Base, TimestampMixin):
    """Tracks idempotent retain, delete, project-move cleanup, and bank-delete jobs."""

    __tablename__ = "hindsight_sync_jobs"
    __table_args__ = (
        Index("ix_hindsight_sync_jobs_status_retry", "status", "next_retry_at"),
        Index(
            "ix_hindsight_sync_jobs_owner_op_status",
            "owner_id",
            "operation_type",
            "status",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    owner_id: Mapped[str] = mapped_column(
        String(36),
        nullable=False,
        index=True,
    )
    operation_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        index=True,
    )
    experience_id: Mapped[str | None] = mapped_column(
        String(36),
        nullable=True,
        index=True,
    )
    project_id: Mapped[str | None] = mapped_column(
        String(36),
        nullable=True,
        index=True,
    )
    bank_id: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        index=True,
    )
    document_id: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
    )
    target_revision: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )
    dedupe_key: Mapped[str] = mapped_column(
        String(255),
        unique=True,
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(24),
        default="pending",
        nullable=False,
        index=True,
    )
    attempt_count: Mapped[int] = mapped_column(
        Integer,
        default=0,
        nullable=False,
    )
    max_attempts: Mapped[int] = mapped_column(
        Integer,
        default=6,
        nullable=False,
    )
    next_retry_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=_utc_now,
        nullable=False,
        index=True,
    )
    locked_by: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
    )
    locked_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        index=True,
    )
    error_category: Mapped[str | None] = mapped_column(
        String(32),
        nullable=True,
    )
    last_error: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
