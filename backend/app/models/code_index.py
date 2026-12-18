"""SQLite models for Milestone 4 read-only source code indexing (separate from Hindsight)."""

import uuid

from sqlalchemy import (
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin


class IndexedRepositoryFile(Base, TimestampMixin):
    """Tracks one indexed source file and its Git blob SHA for incremental re-indexing."""

    __tablename__ = "indexed_repository_files"
    __table_args__ = (
        UniqueConstraint(
            "repository_link_id",
            "file_path",
            name="uq_indexed_repo_file_path",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    repository_link_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("github_repository_links.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    owner_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    file_path: Mapped[str] = mapped_column(String(512), nullable=False)
    blob_sha: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    branch: Mapped[str] = mapped_column(String(120), nullable=False)
    commit_sha: Mapped[str | None] = mapped_column(String(64), nullable=True)
    language: Mapped[str | None] = mapped_column(String(48), nullable=True)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    line_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    chunk_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    chunks: Mapped[list["IndexedCodeChunk"]] = relationship(
        back_populates="indexed_file",
        cascade="all, delete-orphan",
    )


class IndexedCodeChunk(Base, TimestampMixin):
    """Language-aware source code chunk backed by SQLite FTS5 full-text search."""

    __tablename__ = "indexed_code_chunks"
    __table_args__ = (
        UniqueConstraint(
            "indexed_file_id",
            "chunk_index",
            name="uq_indexed_code_chunk_file_order",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    indexed_file_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("indexed_repository_files.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    repository_link_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("github_repository_links.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    owner_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    repository_full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    branch: Mapped[str] = mapped_column(String(120), nullable=False)
    commit_sha: Mapped[str | None] = mapped_column(String(64), nullable=True)
    file_path: Mapped[str] = mapped_column(String(512), nullable=False, index=True)
    chunk_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    symbol_name: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    chunk_type: Mapped[str] = mapped_column(String(48), default="block", nullable=False)
    language: Mapped[str | None] = mapped_column(String(48), nullable=True, index=True)
    start_line: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    end_line: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    indexed_file: Mapped["IndexedRepositoryFile"] = relationship(
        back_populates="chunks"
    )
