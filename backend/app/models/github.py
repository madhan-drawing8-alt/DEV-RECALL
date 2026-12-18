"""GitHub App SQLAlchemy ORM models (user connections, installations, repo links)."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models.project import Project
    from app.models.user import User


class GitHubOAuthState(Base, TimestampMixin):
    """Single-use OAuth state nonce bound to a DEVRECALL user session."""

    __tablename__ = "github_oauth_states"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    used_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    return_url: Mapped[str | None] = mapped_column(String(500), nullable=True)

    user: Mapped["User"] = relationship()


class GitHubConnection(Base, TimestampMixin):
    """Authenticated user's encrypted GitHub OAuth connection metadata."""

    __tablename__ = "github_connections"

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    github_user_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        index=True,
    )
    github_login: Mapped[str] = mapped_column(String(100), nullable=False)
    github_avatar_url: Mapped[str | None] = mapped_column(String(500), nullable=True)

    encrypted_access_token: Mapped[str] = mapped_column(Text, nullable=False)
    token_type: Mapped[str] = mapped_column(String(32), default="bearer", nullable=False)
    token_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    user: Mapped["User"] = relationship()
    installations: Mapped[list["GitHubInstallation"]] = relationship(
        back_populates="connection",
        cascade="all, delete-orphan",
    )


class GitHubInstallation(Base, TimestampMixin):
    """Verified GitHub App installation owned/accessible by a connected user."""

    __tablename__ = "github_installations"
    __table_args__ = (
        UniqueConstraint(
            "owner_id",
            "installation_id",
            name="uq_github_installation_owner_inst",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    connection_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("github_connections.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    owner_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    installation_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    account_login: Mapped[str] = mapped_column(String(100), nullable=False)
    account_type: Mapped[str] = mapped_column(String(32), nullable=False)
    repository_selection: Mapped[str] = mapped_column(
        String(32),
        default="selected",
        nullable=False,
    )
    permissions_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    suspended_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    last_synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    connection: Mapped["GitHubConnection"] = relationship(
        back_populates="installations"
    )
    owner: Mapped["User"] = relationship()
    repository_links: Mapped[list["GitHubRepositoryLink"]] = relationship(
        back_populates="installation",
    )


class GitHubRepositoryLink(Base, TimestampMixin):
    """Links an owned DEVRECALL Project to an authorized read-only GitHub repository."""

    __tablename__ = "github_repository_links"
    __table_args__ = (
        UniqueConstraint(
            "owner_id",
            "github_repo_id",
            name="uq_github_repo_links_owner_repo",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36),
        primary_key=True,
        default=lambda: str(uuid.uuid4()),
    )
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("projects.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    owner_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    installation_record_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey("github_installations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    installation_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    github_repo_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    default_branch: Mapped[str | None] = mapped_column(String(100), nullable=True)
    is_private: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    # Read-only repository indexing metadata (populated in Milestone 4).
    index_status: Mapped[str] = mapped_column(
        String(32),
        default="never_indexed",
        nullable=False,
        index=True,
    )
    indexed_branch: Mapped[str | None] = mapped_column(String(120), nullable=True)
    last_indexed_sha: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_indexed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    indexed_files_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    indexed_chunks_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    skipped_files_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)

    project: Mapped["Project"] = relationship()
    owner: Mapped["User"] = relationship()
    installation: Mapped["GitHubInstallation | None"] = relationship(
        back_populates="repository_links"
    )
