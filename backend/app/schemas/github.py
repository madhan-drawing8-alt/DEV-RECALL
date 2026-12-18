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
    """List of repositories accessible to the user's verified installations."""

    items: list[GitHubRepositoryItem]
    total: int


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
