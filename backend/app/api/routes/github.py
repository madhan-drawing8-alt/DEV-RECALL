"""FastAPI routes for Phase 5 GitHub App authentication, discovery & project linking."""

from urllib.parse import urlencode

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_github_service
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.security import bearer_scheme, get_current_session, get_current_user
from app.db.session import get_db
from app.models.github import (
    GitHubConnection,
    GitHubInstallation,
    GitHubRepositoryLink,
)
from app.models.user import User
from app.schemas.github import (
    GitHubBranchesResponse,
    GitHubCallbackResponse,
    GitHubConnectUrlResponse,
    GitHubDisconnectResponse,
    GitHubFileResponse,
    GitHubInstallationsResponse,
    GitHubRepositoriesResponse,
    GitHubStatusResponse,
    GitHubTreeResponse,
    ProjectGitHubLinkCreate,
    ProjectGitHubLinkResponse,
)
from app.services.github import (
    GitHubService,
    serialize_installation,
    serialize_repository_link,
)

router = APIRouter(prefix="/github", tags=["github"])
project_github_router = APIRouter(prefix="/projects", tags=["github"])

GITHUB_TOKEN_AUTH_CODES = {"github_token_unauthorized", "github_token_corrupted"}


def _translate_upstream_token_error(exc: AppError) -> AppError:
    """Never emit HTTP 401 for upstream GitHub token errors so DEVRECALL sessions stay intact."""
    if exc.code in GITHUB_TOKEN_AUTH_CODES and exc.status_code == status.HTTP_401_UNAUTHORIZED:
        return AppError(
            message=exc.message,
            code=exc.code,
            status_code=status.HTTP_424_FAILED_DEPENDENCY,
            details=exc.details,
        )
    return exc


def _wants_browser_redirect(request: Request, response_mode: str | None) -> bool:
    if response_mode == "redirect":
        return True
    if response_mode == "json":
        return False
    accept = request.headers.get("accept", "").lower()
    return "text/html" in accept


def _build_return_redirect(base_return_url: str, **params: str) -> RedirectResponse:
    clean_params = {k: v for k, v in params.items() if v}
    sep = "&" if "?" in base_return_url else "?"
    target = f"{base_return_url}{sep}{urlencode(clean_params)}" if clean_params else base_return_url
    return RedirectResponse(url=target, status_code=status.HTTP_302_FOUND)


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
    origin: str | None = Header(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubConnectUrlResponse:
    """Create a user-bound one-time OAuth state and return the GitHub authorization URL."""
    authorize_url, install_url, expires_at = github_service.build_connect_urls(
        db,
        current_user.id,
        frontend_origin=origin,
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
    request: Request,
    code: str | None = Query(default=None, min_length=1, max_length=512),
    state: str | None = Query(default=None, min_length=10, max_length=4096),
    error: str | None = Query(default=None, max_length=100),
    error_description: str | None = Query(default=None, max_length=400),
    response_mode: str | None = Query(default=None, pattern="^(json|redirect)$"),
    optional_user: User | None = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubCallbackResponse | RedirectResponse:
    """Handle GitHub OAuth redirect or JSON API callback with cancellation/replay safety."""
    browser_mode = _wants_browser_redirect(request, response_mode)
    expected_uid = optional_user.id if optional_user is not None else None

    if error:
        return_url = github_service.consume_cancelled_state_best_effort(
            db, state, expected_user_id=expected_uid
        )
        cancelled = error.strip().lower() == "access_denied"
        if browser_mode:
            if cancelled:
                return _build_return_redirect(return_url, github="cancelled")
            return _build_return_redirect(
                return_url,
                github="error",
                code="github_oauth_denied",
            )
        raise AppError(
            message=(
                "GitHub authorization was cancelled by the user."
                if cancelled
                else f"GitHub authorization failed: {(error_description or error).strip()}"
            ),
            code="github_oauth_cancelled" if cancelled else "github_oauth_rejected",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if not code or not state:
        if browser_mode:
            return _build_return_redirect(
                settings.github_frontend_return_url,
                github="error",
                code="missing_oauth_params",
            )
        raise AppError(
            message="Both OAuth 'code' and 'state' parameters are required.",
            code="missing_oauth_code" if not code else "missing_oauth_state",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    try:
        connection, installations, return_url = (
            await github_service.complete_oauth_callback_with_return(
                db,
                code=code,
                state=state,
                expected_user_id=expected_uid,
            )
        )
    except AppError as exc:
        if browser_mode:
            return _build_return_redirect(
                settings.github_frontend_return_url,
                github="error",
                code=exc.code,
            )
        raise

    if browser_mode:
        return _build_return_redirect(
            return_url,
            github="connected",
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
    try:
        rows = await github_service.get_user_installations(
            db, current_user, refresh=refresh
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc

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
    q: str | None = Query(default=None, max_length=120),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubRepositoriesResponse:
    """List, search, and paginate authorized repositories for the connected user."""
    try:
        items, total = await github_service.list_accessible_repositories_paginated(
            db,
            current_user,
            installation_id=installation_id,
            q=q,
            page=page,
            page_size=page_size,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc

    return GitHubRepositoriesResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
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


@project_github_router.get(
    "/{project_id}/github/link",
    response_model=ProjectGitHubLinkResponse | None,
    summary="Get the GitHub repository linked to an owned project",
)
def get_project_github_link(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> ProjectGitHubLinkResponse | None:
    """Return the project's linked repository summary, or null if unlinked."""
    link = github_service.get_project_repository_link(db, current_user, project_id)
    return serialize_repository_link(link) if link is not None else None


@project_github_router.post(
    "/{project_id}/github/link",
    response_model=ProjectGitHubLinkResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Link an authorized read-only GitHub repository to an owned project",
)
async def link_project_github_repository(
    project_id: str,
    payload: ProjectGitHubLinkCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> ProjectGitHubLinkResponse:
    """Verify project + live GitHub ownership, then link repo in SQLite."""
    try:
        link = await github_service.link_project_repository(
            db,
            current_user,
            project_id=project_id,
            installation_id=payload.installation_id,
            github_repo_id=payload.github_repo_id,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc

    return serialize_repository_link(link)


@project_github_router.delete(
    "/{project_id}/github/link",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Unlink the GitHub repository from an owned project",
)
def unlink_project_github_repository(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> Response:
    """Remove only the GitHubRepositoryLink while preserving project and memories."""
    github_service.unlink_project_repository(db, current_user, project_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@project_github_router.get(
    "/{project_id}/github/branches",
    response_model=GitHubBranchesResponse,
    summary="List branches of an owned project's linked GitHub repository",
)
async def get_project_github_branches(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubBranchesResponse:
    """Fetch read-only branches via an ephemeral installation token."""
    try:
        default_branch, branches = await github_service.get_project_repository_branches(
            db, current_user, project_id=project_id
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc

    return GitHubBranchesResponse(default_branch=default_branch, items=branches)


@project_github_router.get(
    "/{project_id}/github/tree",
    response_model=GitHubTreeResponse,
    summary="Browse a directory in an owned project's linked GitHub repository",
)
async def get_project_github_tree(
    project_id: str,
    path: str = Query(default="", max_length=500),
    ref: str | None = Query(default=None, max_length=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubTreeResponse:
    """Return read-only directory entries for the linked repository path/ref."""
    try:
        link, resolved_ref, clean_path, entries = await github_service.get_project_repository_tree(
            db,
            current_user,
            project_id=project_id,
            path=path,
            ref=ref,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc

    return GitHubTreeResponse(
        project_id=link.project_id,
        full_name=link.full_name,
        ref=resolved_ref,
        path=clean_path,
        items=entries,
    )


@project_github_router.get(
    "/{project_id}/github/file",
    response_model=GitHubFileResponse,
    summary="View a file safely in an owned project's linked GitHub repository",
)
async def get_project_github_file(
    project_id: str,
    path: str = Query(..., min_length=1, max_length=500),
    ref: str | None = Query(default=None, max_length=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    github_service: GitHubService = Depends(get_github_service),
) -> GitHubFileResponse:
    """Return decoded text content or explicit binary/large/unsupported metadata."""
    try:
        return await github_service.get_project_repository_file(
            db,
            current_user,
            project_id=project_id,
            path=path,
            ref=ref,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc
