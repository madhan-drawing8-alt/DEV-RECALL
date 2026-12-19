"""Pydantic schemas for GitHub App connection, installation, and repository endpoints."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class GitHubStatusResponse(BaseModel):
    """Non-secret GitHub App status and authenticated user's connection summary."""

    enabled: bool
    configured: bool
    status: Literal["ready", "unconfigured", "disabled"]
    missing_config: list[str] = Field(default_factory=list)
    app_slug: str | None = None
    oauth_redirect_uri: str

    connected: bool
    github_user_id: str | None = None
    github_login: str | None = None
    github_avatar_url: str | None = None
    token_expires_at: datetime | None = None
    installation_count: int = 0
    linked_repository_count: int = 0


class GitHubConnectUrlResponse(BaseModel):
    """OAuth authorization URL and optional App install URL generated for the user."""

    authorize_url: str
    install_url: str | None = None
    expires_at: datetime


class GitHubInstallationResponse(BaseModel):
    """Serialized GitHub App installation authorized for the current user."""

    id: str
    installation_id: int
    account_login: str
    account_type: str
    repository_selection: str
    permissions: dict[str, str] = Field(default_factory=dict)
    read_only_verified: bool
    suspended_at: datetime | None = None
    last_synced_at: datetime | None = None


class GitHubInstallationsResponse(BaseModel):
    """List of authorized GitHub App installations for the current user."""

    items: list[GitHubInstallationResponse]
    total: int


class GitHubRepositoryItem(BaseModel):
    """Read-only repository summary retrieved from an authorized installation."""

    github_repo_id: int
    name: str
    full_name: str
    owner_login: str
    is_private: bool
    default_branch: str | None = None
    html_url: str
    description: str | None = None
    language: str | None = None
    installation_id: int
    permissions: dict[str, bool] = Field(default_factory=dict)


class GitHubRepositoriesResponse(BaseModel):
    """Paginated list of repositories accessible to the user's verified installations."""

    items: list[GitHubRepositoryItem]
    total: int
    page: int = 1
    page_size: int = 20


class ProjectGitHubLinkCreate(BaseModel):
    """Request payload to bind an authorized GitHub repository to an owned project."""

    installation_id: int = Field(..., ge=1)
    github_repo_id: int = Field(..., ge=1)


class ProjectGitHubLinkResponse(BaseModel):
    """Serialized read-only repository link attached to a DEVRECALL project."""

    id: str
    project_id: str
    installation_id: int
    github_repo_id: int
    full_name: str
    default_branch: str | None = None
    is_private: bool
    permissions: dict[str, bool] = Field(default_factory=lambda: {"pull": True})
    index_status: str
    indexed_branch: str | None = None
    last_indexed_sha: str | None = None
    last_indexed_at: datetime | None = None
    indexed_files_count: int = 0
    indexed_chunks_count: int = 0
    skipped_files_count: int = 0
    last_error: str | None = None
    is_demo_fixture: bool = False
    created_at: datetime
    updated_at: datetime


class GitHubCallbackResponse(BaseModel):
    """Result returned after verifying OAuth state, exchanging code, and syncing installations."""

    connected: bool
    github_user_id: str
    github_login: str
    github_avatar_url: str | None = None
    installations: list[GitHubInstallationResponse] = Field(default_factory=list)


class GitHubDisconnectResponse(BaseModel):
    """Confirmation after revoking and deleting stored GitHub connection records."""

    disconnected: bool
    removed_installations: int
    removed_repository_links: int


class GitHubBranchItem(BaseModel):
    """Read-only branch summary for a linked repository."""

    name: str
    commit_sha: str
    protected: bool = False


class GitHubBranchesResponse(BaseModel):
    """Branches accessible on the linked repository."""

    default_branch: str | None = None
    items: list[GitHubBranchItem] = Field(default_factory=list)


class GitHubTreeEntry(BaseModel):
    """Single directory or file entry in a linked GitHub repository tree."""

    name: str
    path: str
    entry_type: str
    size: int = 0
    sha: str
    html_url: str | None = None


class GitHubTreeResponse(BaseModel):
    """Directory listing for a path/ref inside a linked repository."""

    project_id: str
    full_name: str
    ref: str
    path: str
    items: list[GitHubTreeEntry] = Field(default_factory=list)


class GitHubFileResponse(BaseModel):
    """Safe read-only source file preview or unsupported/binary/large-file metadata."""

    project_id: str
    full_name: str
    ref: str
    path: str
    name: str
    sha: str
    size: int
    encoding: str | None = None
    language: str | None = None
    is_binary: bool = False
    is_too_large: bool = False
    viewable: bool = False
    unsupported_reason: str | None = None
    content: str | None = None
    line_count: int = 0
    html_url: str | None = None

