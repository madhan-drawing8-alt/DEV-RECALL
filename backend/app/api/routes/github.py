"""FastAPI routes for Phase 5 Milestone 1 GitHub App authentication and discovery."""

from fastapi import APIRouter, Depends, Query
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_github_service
from app.core.config import Settings, get_settings
from app.core.security import bearer_scheme, get_current_session, get_current_user
from app.db.session import get_db
from app.models.github import (
    GitHubConnection,
    GitHubInstallation,
    GitHubRepositoryLink,
)
from app.models.user import User
from app.schemas.github import (
    GitHubCallbackResponse,
    GitHubConnectUrlResponse,
    GitHubDisconnectResponse,
    GitHubInstallationsResponse,
    GitHubRepositoriesResponse,
    GitHubStatusResponse,
)
from app.services.github import GitHubService, serialize_installation

router = APIRouter(prefix="/github", tags=["github"])


def get_optional_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User | None:
    """Validate Bearer token when provided, or return None on top-level browser redirect."""
    if credentials is None:
        return None
    user, _ = get_current_session(credentials=credentials, db=db, settings=settings)
    return user


@router.get(
    "/status",
    response_model=GitHubStatusResponse,
    summary="Check non-secret GitHub App status and current user connection",
)
def get_github_status(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubStatusResponse:
    """Report backend GitHub App readiness and user connection metadata without secrets."""
    cfg = github_service.get_config_status()
    connection = db.scalar(
        select(GitHubConnection).where(GitHubConnection.user_id == current_user.id)
    )
    inst_count = (
        db.scalar(
            select(func.count())
            .select_from(GitHubInstallation)
            .where(GitHubInstallation.owner_id == current_user.id)
        )
        or 0
    )
    link_count = (
        db.scalar(
            select(func.count())
            .select_from(GitHubRepositoryLink)
            .where(GitHubRepositoryLink.owner_id == current_user.id)
        )
        or 0
    )

    return GitHubStatusResponse(
        enabled=cfg.enabled,
        configured=cfg.configured,
        status=cfg.status,
        missing_config=cfg.missing_config,
        app_slug=settings.github_app_slug,
        oauth_redirect_uri=settings.github_oauth_redirect_uri,
        connected=connection is not None,
        github_user_id=connection.github_user_id if connection else None,
        github_login=connection.github_login if connection else None,
        github_avatar_url=connection.github_avatar_url if connection else None,
        token_expires_at=connection.token_expires_at if connection else None,
        installation_count=int(inst_count),
        linked_repository_count=int(link_count),
    )


@router.get(
    "/connect-url",
    response_model=GitHubConnectUrlResponse,
    summary="Generate signed one-time GitHub OAuth authorization URL",
)
def get_github_connect_url(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubConnectUrlResponse:
    """Create a user-bound one-time OAuth state and return the GitHub authorization URL."""
    authorize_url, install_url, expires_at = github_service.build_connect_urls(
        db, current_user.id
    )
    return GitHubConnectUrlResponse(
        authorize_url=authorize_url,
        install_url=install_url,
        expires_at=expires_at,
    )


@router.get(
    "/callback",
    response_model=GitHubCallbackResponse,
    summary="Complete GitHub App OAuth callback and sync verified installations",
)
async def github_oauth_callback(
    code: str = Query(..., min_length=1, max_length=512),
    state: str = Query(..., min_length=10, max_length=4096),
    optional_user: User | None = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubCallbackResponse:
    """Validate single-use OAuth state, exchange code, and store encrypted connection."""
    connection, installations = await github_service.complete_oauth_callback(
        db,
        code=code,
        state=state,
        expected_user_id=optional_user.id if optional_user is not None else None,
    )
    return GitHubCallbackResponse(
        connected=True,
        github_user_id=connection.github_user_id,
        github_login=connection.github_login,
        github_avatar_url=connection.github_avatar_url,
        installations=[serialize_installation(row) for row in installations],
    )


@router.get(
    "/installations",
    response_model=GitHubInstallationsResponse,
    summary="List verified GitHub App installations for the authenticated user",
)
async def list_github_installations(
    refresh: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubInstallationsResponse:
    """List (and optionally refresh via GitHub API) installations owned by the user."""
    rows = await github_service.get_user_installations(
        db, current_user, refresh=refresh
    )
    serialized = [serialize_installation(row) for row in rows]
    return GitHubInstallationsResponse(
        items=serialized,
        total=len(serialized),
    )


@router.get(
    "/repositories",
    response_model=GitHubRepositoriesResponse,
    summary="List read-only repositories accessible via user's verified installations",
)
async def list_github_repositories(
    installation_id: int | None = Query(default=None, ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubRepositoriesResponse:
    """List repositories authorized for both the GitHub App and the connected user."""
    items = await github_service.list_accessible_repositories(
        db, current_user, installation_id=installation_id
    )
    return GitHubRepositoriesResponse(
        items=items,
        total=len(items),
    )


@router.delete(
    "/connection",
    response_model=GitHubDisconnectResponse,
    summary="Disconnect GitHub account and remove stored encrypted tokens/links",
)
def delete_github_connection(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubDisconnectResponse:
    """Disconnect the user's GitHub account without modifying projects or Hindsight."""
    removed_installs, removed_links = github_service.disconnect_user(
        db, current_user
    )
    return GitHubDisconnectResponse(
        disconnected=True,
        removed_installations=removed_installs,
        removed_repository_links=removed_links,
    )
