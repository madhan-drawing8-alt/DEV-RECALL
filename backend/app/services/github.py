"""Secure GitHub App integration service (RS256 JWT, Fernet tokens, OAuth & read-only repos)."""

import asyncio
import base64
import logging
import re
import secrets
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote, urlencode

import httpx
import jwt
from cryptography.fernet import Fernet, InvalidToken
from fastapi import status
from jwt import ExpiredSignatureError, InvalidTokenError
from sqlalchemy import delete, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.serializers import get_owned_project_or_404
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.models.github import (
    GitHubConnection,
    GitHubInstallation,
    GitHubOAuthState,
    GitHubRepositoryLink,
)
from app.models.user import User
from app.schemas.github import (
    GitHubBranchItem,
    GitHubFileResponse,
    GitHubInstallationResponse,
    GitHubRepositoryItem,
    GitHubTreeEntry,
    ProjectGitHubLinkResponse,
)

logger = logging.getLogger(__name__)

GITHUB_API_VERSION = "2022-11-28"
MAX_EXPLORER_FILE_BYTES = 512 * 1024  # 512 KB safe read-only preview cap

BINARY_EXTENSIONS = frozenset(
    {
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".tiff",
        ".pdf", ".zip", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar",
        ".exe", ".dll", ".so", ".dylib", ".node", ".bin", ".dat", ".o", ".a",
        ".lib", ".class", ".jar", ".war", ".pyc", ".pyo", ".wasm",
        ".woff", ".woff2", ".ttf", ".otf", ".eot",
        ".mp3", ".wav", ".ogg", ".flac", ".mp4", ".mov", ".avi", ".mkv", ".webm",
        ".db", ".sqlite", ".sqlite3", ".parquet", ".feather", ".pickle", ".pkl",
    }
)

EXTENSION_LANGUAGES = {
    ".py": "python",
    ".ts": "typescript",
    ".tsx": "tsx",
    ".js": "javascript",
    ".jsx": "jsx",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".json": "json",
    ".md": "markdown",
    ".mdx": "markdown",
    ".yml": "yaml",
    ".yaml": "yaml",
    ".toml": "toml",
    ".ini": "ini",
    ".cfg": "ini",
    ".env": "dotenv",
    ".sh": "bash",
    ".bash": "bash",
    ".ps1": "powershell",
    ".sql": "sql",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".scss": "scss",
    ".svg": "svg",
    ".xml": "xml",
    ".go": "go",
    ".rs": "rust",
    ".java": "java",
    ".kt": "kotlin",
    ".cs": "csharp",
    ".cpp": "cpp",
    ".c": "c",
    ".h": "c",
    ".hpp": "cpp",
    ".rb": "ruby",
    ".php": "php",
    ".txt": "text",
    ".gitignore": "text",
    ".dockerignore": "text",
}
TOKEN_REDACT_PATTERN = re.compile(
    r"(?:Bearer\s+[A-Za-z0-9._\-]+|gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class GitHubConfigStatus:
    """Non-secret configuration status for GitHub App integration."""

    enabled: bool
    configured: bool
    status: Literal["ready", "unconfigured", "disabled"]
    missing_config: list[str] = field(default_factory=list)


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _parse_github_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if cleaned.endswith("Z"):
        cleaned = f"{cleaned[:-1]}+00:00"
    try:
        return _normalize_utc(datetime.fromisoformat(cleaned))
    except ValueError:
        return None


def _read_only_permissions_ok(permissions: dict[str, Any] | None) -> bool:
    """Return True when installation repository permissions include no write/admin access."""
    if not permissions:
        return True
    for val in permissions.values():
        if str(val).strip().lower() in {"write", "admin"}:
            return False
    return True


def serialize_installation(row: GitHubInstallation) -> GitHubInstallationResponse:
    """Serialize a GitHubInstallation ORM record into its public schema."""
    perms = {
        str(k): str(v) for k, v in (row.permissions_json or {}).items() if v is not None
    }
    return GitHubInstallationResponse(
        id=row.id,
        installation_id=row.installation_id,
        account_login=row.account_login,
        account_type=row.account_type,
        repository_selection=row.repository_selection,
        permissions=perms,
        read_only_verified=_read_only_permissions_ok(perms),
        suspended_at=row.suspended_at,
        last_synced_at=row.last_synced_at,
    )


def serialize_repository_link(link: GitHubRepositoryLink) -> ProjectGitHubLinkResponse:
    """Serialize a GitHubRepositoryLink ORM record into ProjectGitHubLinkResponse."""
    return ProjectGitHubLinkResponse(
        id=link.id,
        project_id=link.project_id,
        installation_id=link.installation_id,
        github_repo_id=link.github_repo_id,
        full_name=link.full_name,
        default_branch=link.default_branch,
        is_private=link.is_private,
        permissions={"pull": True},
        index_status=link.index_status,
        indexed_branch=link.indexed_branch,
        last_indexed_sha=link.last_indexed_sha,
        last_indexed_at=link.last_indexed_at,
        indexed_files_count=link.indexed_files_count,
        indexed_chunks_count=link.indexed_chunks_count,
        skipped_files_count=link.skipped_files_count,
        last_error=link.last_error,
        is_demo_fixture=bool(link.installation_id == 0 and link.github_repo_id < 0),
        created_at=link.created_at,
        updated_at=link.updated_at,
    )


class GitHubService:
    """Manages GitHub App authentication, encrypted OAuth storage, and read-only discovery."""

    def __init__(
        self,
        settings: Settings | None = None,
        http_client_factory: Callable[[Settings], httpx.AsyncClient] | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._http_client_factory = http_client_factory
        self._client: httpx.AsyncClient | None = None
        self._lock = asyncio.Lock()

    @property
    def is_enabled(self) -> bool:
        return self._settings.github_enabled

    def _secret_value(self, secret: Any) -> str | None:
        if secret is None:
            return None
        val = secret.get_secret_value().strip()
        return val or None

    def _sanitize_error(self, raw_error: str | Exception, *extra_secrets: str | None) -> str:
        text = str(raw_error).strip() or type(raw_error).__name__
        secrets_to_mask = [
            self._secret_value(self._settings.github_client_secret),
            self._secret_value(self._settings.github_app_private_key),
            self._secret_value(self._settings.github_token_encryption_key),
            *extra_secrets,
        ]
        for secret in secrets_to_mask:
            if secret:
                text = text.replace(secret, "[REDACTED]")
        text = TOKEN_REDACT_PATTERN.sub("[REDACTED]", text)
        return text[:300]

    def _load_private_key_pem(self) -> str | None:
        inline_key = self._secret_value(self._settings.github_app_private_key)
        if inline_key:
            return inline_key.replace("\\n", "\n")

        key_path = self._settings.github_app_private_key_path
        if key_path:
            path_obj = Path(key_path)
            if path_obj.is_file():
                try:
                    content = path_obj.read_text(encoding="utf-8").strip()
                    return content or None
                except OSError:
                    return None
        return None

    def _build_fernet(self) -> Fernet | None:
        key_val = self._secret_value(self._settings.github_token_encryption_key)
        if not key_val:
            return None
        try:
            return Fernet(key_val.encode("ascii"))
        except (ValueError, TypeError):
            return None

    def get_config_status(self) -> GitHubConfigStatus:
        """Evaluate non-secret GitHub App configuration completeness."""
        missing: list[str] = []
        if not self._settings.github_enabled:
            missing.append("GITHUB_ENABLED=true")
        if not self._settings.github_app_id:
            missing.append("GITHUB_APP_ID")
        if not self._settings.github_client_id:
            missing.append("GITHUB_CLIENT_ID")
        if not self._secret_value(self._settings.github_client_secret):
            missing.append("GITHUB_CLIENT_SECRET")
        if not self._load_private_key_pem():
            missing.append("GITHUB_APP_PRIVATE_KEY (or valid GITHUB_APP_PRIVATE_KEY_PATH)")
        if self._build_fernet() is None:
            missing.append("GITHUB_TOKEN_ENCRYPTION_KEY (valid Fernet key)")

        if not self._settings.github_enabled:
            status_val: Literal["ready", "unconfigured", "disabled"] = "disabled"
        elif missing:
            status_val = "unconfigured"
        else:
            status_val = "ready"

        return GitHubConfigStatus(
            enabled=self._settings.github_enabled,
            configured=not missing,
            status=status_val,
            missing_config=missing,
        )

    def _require_configured(self) -> None:
        cfg = self.get_config_status()
        if not cfg.configured:
            raise AppError(
                message=(
                    "GitHub App integration is not ready. "
                    f"Missing or invalid backend settings: {', '.join(cfg.missing_config)}."
                ),
                code="github_not_configured",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                details={"missing_config": cfg.missing_config},
            )

    def encrypt_token(self, plain_token: str) -> str:
        """Encrypt a GitHub OAuth user token for at-rest SQLite storage."""
        fernet = self._build_fernet()
        if fernet is None:
            raise AppError(
                message="GITHUB_TOKEN_ENCRYPTION_KEY must be a valid Fernet key.",
                code="github_not_configured",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        clean = plain_token.strip()
        if not clean:
            raise ValueError("Cannot encrypt an empty GitHub token.")
        return fernet.encrypt(clean.encode("utf-8")).decode("ascii")

    def decrypt_token(self, encrypted_token: str) -> str:
        """Decrypt a stored GitHub OAuth token cleanly or ask user to reconnect."""
        fernet = self._build_fernet()
        if fernet is None:
            raise AppError(
                message="GITHUB_TOKEN_ENCRYPTION_KEY must be configured.",
                code="github_not_configured",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        try:
            return fernet.decrypt(encrypted_token.encode("ascii")).decode("utf-8")
        except InvalidToken as exc:
            raise AppError(
                message="Stored GitHub OAuth token is invalid or encrypted with a rotated key. Reconnect GitHub.",
                code="github_token_corrupted",
                status_code=status.HTTP_401_UNAUTHORIZED,
            ) from exc

    def generate_app_jwt(self, ttl_seconds: int = 540) -> str:
        """Sign an RS256 GitHub App JWT (max 10 minutes lifetime per GitHub spec)."""
        self._require_configured()
        private_key_pem = self._load_private_key_pem()
        assert private_key_pem is not None

        bounded_ttl = max(30, min(ttl_seconds, 600))
        now = datetime.now(timezone.utc)
        payload = {
            "iat": int(now.timestamp()) - 60,
            "exp": int(now.timestamp()) + bounded_ttl,
            "iss": str(self._settings.github_app_id),
        }
        try:
            return jwt.encode(payload, private_key_pem, algorithm="RS256")
        except Exception as exc:
            raise AppError(
                message="Failed to sign GitHub App JWT with configured private key.",
                code="github_not_configured",
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            ) from exc

    def _resolve_safe_return_url(self, frontend_origin: str | None) -> str:
        """Restrict OAuth return URLs strictly to configured CORS origins or default."""
        if frontend_origin:
            cleaned = frontend_origin.strip().rstrip("/")
            allowed = {o.strip().rstrip("/") for o in self._settings.cors_origins}
            if cleaned in allowed:
                return f"{cleaned}/settings"
        return self._settings.github_frontend_return_url

    def create_oauth_state(
        self,
        db: Session,
        user_id: str,
        *,
        return_url: str | None = None,
    ) -> tuple[str, datetime]:
        """Create an HMAC-signed OAuth state token backed by a one-time SQLite nonce."""
        now = datetime.now(timezone.utc)
        expires_at = now + timedelta(seconds=self._settings.github_state_ttl_seconds)
        nonce = secrets.token_urlsafe(32)

        db.add(
            GitHubOAuthState(
                id=nonce,
                user_id=user_id,
                expires_at=expires_at,
                return_url=return_url,
            )
        )
        db.commit()

        payload = {
            "sub": user_id,
            "jti": nonce,
            "iat": int(now.timestamp()),
            "exp": int(expires_at.timestamp()),
            "typ": "github_oauth_state",
        }
        state_token = jwt.encode(
            payload,
            self._settings.jwt_secret_key,
            algorithm="HS256",
        )
        return state_token, expires_at

    def consume_oauth_state_with_return(
        self,
        db: Session,
        state_token: str,
        *,
        expected_user_id: str | None = None,
    ) -> tuple[User, str]:
        """Validate HMAC signature, user binding, expiry, consume nonce, and return target URL."""
        if not state_token or not state_token.strip():
            raise AppError(
                message="Missing OAuth state parameter.",
                code="missing_oauth_state",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        try:
            payload = jwt.decode(
                state_token.strip(),
                self._settings.jwt_secret_key,
                algorithms=["HS256"],
            )
        except ExpiredSignatureError as exc:
            raise AppError(
                message="OAuth state has expired. Start GitHub connection again.",
                code="oauth_state_expired",
                status_code=status.HTTP_400_BAD_REQUEST,
            ) from exc
        except InvalidTokenError as exc:
            raise AppError(
                message="Invalid OAuth state signature.",
                code="invalid_oauth_state",
                status_code=status.HTTP_400_BAD_REQUEST,
            ) from exc

        if payload.get("typ") != "github_oauth_state":
            raise AppError(
                message="Invalid OAuth state token type.",
                code="invalid_oauth_state",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        state_user_id = str(payload.get("sub") or "").strip()
        nonce = str(payload.get("jti") or "").strip()
        if not state_user_id or not nonce:
            raise AppError(
                message="Malformed OAuth state claims.",
                code="invalid_oauth_state",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if expected_user_id is not None and state_user_id != expected_user_id:
            raise AppError(
                message="OAuth state belongs to a different DEVRECALL user.",
                code="oauth_state_user_mismatch",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        state_row = db.get(GitHubOAuthState, nonce)
        if state_row is None or state_row.user_id != state_user_id:
            raise AppError(
                message="Unknown OAuth state nonce.",
                code="invalid_oauth_state",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        now = datetime.now(timezone.utc)
        if _normalize_utc(state_row.expires_at) < now:
            raise AppError(
                message="OAuth state nonce has expired.",
                code="oauth_state_expired",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        if state_row.used_at is not None:
            raise AppError(
                message="OAuth state has already been used.",
                code="oauth_state_replayed",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        result = db.execute(
            update(GitHubOAuthState)
            .where(
                GitHubOAuthState.id == nonce,
                GitHubOAuthState.used_at.is_(None),
            )
            .values(used_at=now)
        )
        db.commit()
        if result.rowcount != 1:
            raise AppError(
                message="OAuth state has already been consumed.",
                code="oauth_state_replayed",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        user = db.get(User, state_user_id)
        if user is None or not user.is_active:
            raise AppError(
                message="Associated DEVRECALL user account is inactive or unavailable.",
                code="inactive_user",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        return user, (state_row.return_url or self._settings.github_frontend_return_url)

    def consume_oauth_state(
        self,
        db: Session,
        state_token: str,
        *,
        expected_user_id: str | None = None,
    ) -> User:
        """Validate OAuth state token, consume one-time nonce, and return the bound User."""
        user, _ = self.consume_oauth_state_with_return(
            db, state_token, expected_user_id=expected_user_id
        )
        return user

    def consume_cancelled_state_best_effort(
        self,
        db: Session,
        state_token: str | None,
        *,
        expected_user_id: str | None = None,
    ) -> str:
        """Best-effort consume an unused state on OAuth cancel and return safe frontend URL."""
        if not state_token:
            return self._settings.github_frontend_return_url
        try:
            _, return_url = self.consume_oauth_state_with_return(
                db, state_token, expected_user_id=expected_user_id
            )
            return return_url
        except AppError:
            return self._settings.github_frontend_return_url

    def build_connect_urls(
        self,
        db: Session,
        user_id: str,
        *,
        frontend_origin: str | None = None,
    ) -> tuple[str, str | None, datetime]:
        """Build the GitHub OAuth authorize URL and optional App install URL."""
        self._require_configured()
        safe_return = self._resolve_safe_return_url(frontend_origin)
        state_token, expires_at = self.create_oauth_state(
            db, user_id, return_url=safe_return
        )

        query = urlencode(
            {
                "client_id": self._settings.github_client_id or "",
                "redirect_uri": self._settings.github_oauth_redirect_uri,
                "state": state_token,
            }
        )
        authorize_url = f"{self._settings.github_web_base_url}/login/oauth/authorize?{query}"

        install_url = (
            f"{self._settings.github_web_base_url}/apps/{self._settings.github_app_slug}/installations/new"
            if self._settings.github_app_slug
            else None
        )
        return authorize_url, install_url, expires_at

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is not None:
            return self._client

        async with self._lock:
            if self._client is None:
                if self._http_client_factory is not None:
                    self._client = self._http_client_factory(self._settings)
                else:
                    self._client = httpx.AsyncClient(
                        timeout=self._settings.github_request_timeout_seconds,
                        headers={
                            "User-Agent": f"devrecall-backend/{self._settings.app_version}",
                        },
                    )
        return self._client

    async def aclose(self) -> None:
        """Close the underlying shared httpx.AsyncClient cleanly."""
        async with self._lock:
            client = self._client
            self._client = None
        if client is not None:
            try:
                await client.aclose()
            except Exception as exc:
                logger.warning(
                    "Error closing GitHub HTTP client: %s",
                    self._sanitize_error(exc),
                )

    async def exchange_code_for_user_token(
        self, code: str
    ) -> tuple[str, str, datetime | None]:
        """Exchange a GitHub OAuth callback code for a user-to-server access token."""
        self._require_configured()
        clean_code = code.strip()
        if not clean_code:
            raise AppError(
                message="Missing OAuth authorization code.",
                code="missing_oauth_code",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        client_secret = self._secret_value(self._settings.github_client_secret)
        assert client_secret is not None

        endpoint = f"{self._settings.github_web_base_url}/login/oauth/access_token"
        payload = {
            "client_id": self._settings.github_client_id,
            "client_secret": client_secret,
            "code": clean_code,
            "redirect_uri": self._settings.github_oauth_redirect_uri,
        }

        try:
            client = await self._get_client()
            resp = await client.post(
                endpoint,
                json=payload,
                headers={"Accept": "application/json"},
            )
        except httpx.HTTPError as exc:
            err = self._sanitize_error(exc, clean_code)
            raise AppError(
                message=f"Failed to contact GitHub OAuth token endpoint: {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        if resp.status_code >= 400:
            detail = self._sanitize_error(resp.text, clean_code)
            raise AppError(
                message=f"GitHub OAuth exchange failed (HTTP {resp.status_code}): {detail}",
                code="github_oauth_failed",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        body = resp.json()
        if body.get("error"):
            desc = body.get("error_description") or body.get("error")
            raise AppError(
                message=f"GitHub rejected OAuth code: {self._sanitize_error(str(desc), clean_code)}",
                code="github_oauth_rejected",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        access_token = str(body.get("access_token") or "").strip()
        if not access_token:
            raise AppError(
                message="GitHub OAuth response did not contain an access token.",
                code="github_oauth_failed",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        token_type = str(body.get("token_type") or "bearer").strip() or "bearer"
        expires_in = body.get("expires_in")
        expires_at = (
            datetime.now(timezone.utc) + timedelta(seconds=int(expires_in))
            if isinstance(expires_in, (int, float)) and expires_in > 0
            else None
        )
        return access_token, token_type, expires_at

    async def fetch_github_user(self, user_access_token: str) -> dict[str, Any]:
        """Retrieve authenticated GitHub user identity using their OAuth token."""
        endpoint = f"{self._settings.github_api_base_url}/user"
        try:
            client = await self._get_client()
            resp = await client.get(
                endpoint,
                headers={
                    "Authorization": f"Bearer {user_access_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._sanitize_error(exc, user_access_token)
            raise AppError(
                message=f"Failed to retrieve GitHub user profile: {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        if resp.status_code == 401:
            raise AppError(
                message="GitHub user OAuth token was rejected or revoked.",
                code="github_token_unauthorized",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        if resp.status_code >= 400:
            detail = self._sanitize_error(resp.text, user_access_token)
            raise AppError(
                message=f"GitHub user lookup failed (HTTP {resp.status_code}): {detail}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        data = resp.json()
        if not data.get("id") or not data.get("login"):
            raise AppError(
                message="GitHub user response lacked expected id/login fields.",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        return data

    async def fetch_user_installations(
        self, user_access_token: str
    ) -> list[dict[str, Any]]:
        """List App installations strictly accessible to this GitHub user."""
        endpoint = f"{self._settings.github_api_base_url}/user/installations?per_page=100"
        try:
            client = await self._get_client()
            resp = await client.get(
                endpoint,
                headers={
                    "Authorization": f"Bearer {user_access_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._sanitize_error(exc, user_access_token)
            raise AppError(
                message=f"Failed to query GitHub user installations: {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        if resp.status_code == 401:
            raise AppError(
                message="GitHub OAuth token expired or revoked. Please reconnect GitHub.",
                code="github_token_unauthorized",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        if resp.status_code >= 400:
            detail = self._sanitize_error(resp.text, user_access_token)
            raise AppError(
                message=f"GitHub installation lookup failed (HTTP {resp.status_code}): {detail}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        body = resp.json()
        return list(body.get("installations") or [])

    def _upsert_user_installations(
        self,
        db: Session,
        *,
        connection: GitHubConnection,
        owner_id: str,
        remote_installations: list[dict[str, Any]],
    ) -> list[GitHubInstallation]:
        """Synchronize verified GitHub installations owned by this user in SQLite."""
        now = datetime.now(timezone.utc)
        existing_rows = db.scalars(
            select(GitHubInstallation).where(
                GitHubInstallation.owner_id == owner_id
            )
        ).all()
        by_inst_id = {row.installation_id: row for row in existing_rows}
        seen_ids: set[int] = set()
        synced: list[GitHubInstallation] = []

        for item in remote_installations:
            inst_id_raw = item.get("id")
            if not isinstance(inst_id_raw, int):
                continue
            seen_ids.add(inst_id_raw)
            account = item.get("account") or {}
            account_login = str(account.get("login") or "unknown")
            account_type = str(account.get("type") or "User")
            repo_selection = str(item.get("repository_selection") or "selected")
            permissions = dict(item.get("permissions") or {})
            suspended_at = _parse_github_datetime(item.get("suspended_at"))

            row = by_inst_id.get(inst_id_raw)
            if row is None:
                row = GitHubInstallation(
                    connection_id=connection.id,
                    owner_id=owner_id,
                    installation_id=inst_id_raw,
                    account_login=account_login,
                    account_type=account_type,
                    repository_selection=repo_selection,
                    permissions_json=permissions,
                    suspended_at=suspended_at,
                    last_synced_at=now,
                )
            else:
                row.connection_id = connection.id
                row.account_login = account_login
                row.account_type = account_type
                row.repository_selection = repo_selection
                row.permissions_json = permissions
                row.suspended_at = suspended_at
                row.last_synced_at = now
            db.add(row)
            synced.append(row)

        # Remove stale installations no longer accessible to this GitHub user.
        for old_inst_id, old_row in by_inst_id.items():
            if old_inst_id not in seen_ids:
                db.delete(old_row)

        db.commit()
        for row in synced:
            db.refresh(row)
        synced.sort(key=lambda r: (r.account_login.lower(), r.installation_id))
        return synced

    async def complete_oauth_callback_with_return(
        self,
        db: Session,
        *,
        code: str,
        state: str,
        expected_user_id: str | None = None,
    ) -> tuple[GitHubConnection, list[GitHubInstallation], str]:
        """Verify state, exchange code, store encrypted token, and return redirect URL."""
        self._require_configured()
        user, return_url = self.consume_oauth_state_with_return(
            db, state, expected_user_id=expected_user_id
        )

        access_token, token_type, expires_at = await self.exchange_code_for_user_token(
            code
        )
        gh_user = await self.fetch_github_user(access_token)
        remote_installs = await self.fetch_user_installations(access_token)

        encrypted_token = self.encrypt_token(access_token)
        now = datetime.now(timezone.utc)
        gh_user_id = str(gh_user["id"])
        gh_login = str(gh_user["login"])
        gh_avatar = gh_user.get("avatar_url")

        connection = db.scalar(
            select(GitHubConnection).where(GitHubConnection.user_id == user.id)
        )
        if connection is None:
            connection = GitHubConnection(
                user_id=user.id,
                github_user_id=gh_user_id,
                github_login=gh_login,
                github_avatar_url=str(gh_avatar) if gh_avatar else None,
                encrypted_access_token=encrypted_token,
                token_type=token_type,
                token_expires_at=expires_at,
                last_verified_at=now,
            )
        else:
            connection.github_user_id = gh_user_id
            connection.github_login = gh_login
            connection.github_avatar_url = str(gh_avatar) if gh_avatar else None
            connection.encrypted_access_token = encrypted_token
            connection.token_type = token_type
            connection.token_expires_at = expires_at
            connection.last_verified_at = now

        user.external_identity_id = f"github:{gh_user_id}"
        db.add(user)
        db.add(connection)
        db.commit()
        db.refresh(connection)

        installations = self._upsert_user_installations(
            db,
            connection=connection,
            owner_id=user.id,
            remote_installations=remote_installs,
        )
        return connection, installations, return_url

    async def complete_oauth_callback(
        self,
        db: Session,
        *,
        code: str,
        state: str,
        expected_user_id: str | None = None,
    ) -> tuple[GitHubConnection, list[GitHubInstallation]]:
        """Verify state, exchange code, fetch GitHub user + installations, and store encrypted token."""
        connection, installations, _ = await self.complete_oauth_callback_with_return(
            db,
            code=code,
            state=state,
            expected_user_id=expected_user_id,
        )
        return connection, installations

    def _get_user_connection_or_error(
        self, db: Session, user_id: str
    ) -> GitHubConnection:
        connection = db.scalar(
            select(GitHubConnection).where(GitHubConnection.user_id == user_id)
        )
        if connection is None:
            raise AppError(
                message="GitHub account is not connected for this user.",
                code="github_not_connected",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        return connection

    async def get_user_installations(
        self,
        db: Session,
        user: User,
        *,
        refresh: bool = False,
    ) -> list[GitHubInstallation]:
        """Return verified GitHub App installations belonging to the current user."""
        connection = db.scalar(
            select(GitHubConnection).where(GitHubConnection.user_id == user.id)
        )
        if connection is None:
            return []

        if refresh:
            self._require_configured()
            user_token = self.decrypt_token(connection.encrypted_access_token)
            remote_installs = await self.fetch_user_installations(user_token)
            connection.last_verified_at = datetime.now(timezone.utc)
            db.add(connection)
            db.commit()
            return self._upsert_user_installations(
                db,
                connection=connection,
                owner_id=user.id,
                remote_installations=remote_installs,
            )

        rows = db.scalars(
            select(GitHubInstallation)
            .where(GitHubInstallation.owner_id == user.id)
            .order_by(GitHubInstallation.account_login.asc())
        ).all()
        return list(rows)

    async def create_ephemeral_installation_token(
        self,
        db: Session,
        user: User,
        installation_id: int,
        *,
        include_pull_requests: bool = False,
    ) -> tuple[str, datetime | None]:
        """Mint a read-only installation access token in memory after ownership check."""
        self._require_configured()
        connection = self._get_user_connection_or_error(db, user.id)
        owned_inst = db.scalar(
            select(GitHubInstallation).where(
                GitHubInstallation.owner_id == user.id,
                GitHubInstallation.installation_id == installation_id,
            )
        )
        if owned_inst is None:
            raise AppError(
                message="GitHub installation not found or not accessible by this user.",
                code="github_installation_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        # Cross-verify live against GitHub that the user's OAuth token still owns this installation.
        user_token = self.decrypt_token(connection.encrypted_access_token)
        remote_installs = await self.fetch_user_installations(user_token)
        synced = self._upsert_user_installations(
            db,
            connection=connection,
            owner_id=user.id,
            remote_installations=remote_installs,
        )
        matched_inst = next(
            (item for item in synced if item.installation_id == installation_id), None
        )
        if matched_inst is None:
            raise AppError(
                message="GitHub installation access is no longer authorized for your account.",
                code="github_installation_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        perms_payload: dict[str, str] = {"contents": "read", "metadata": "read"}
        if include_pull_requests:
            pr_perm = str(
                (matched_inst.permissions_json or {}).get("pull_requests") or ""
            ).strip().lower()
            if pr_perm not in {"read", "write"}:
                raise AppError(
                    message=(
                        "Read-only Pull Requests permission is required on your DEVRECALL GitHub App "
                        "installation to inspect pull requests. Enable 'Pull requests: Read-only' in "
                        "GitHub App settings and approve the updated installation permissions."
                    ),
                    code="github_pr_permission_required",
                    status_code=status.HTTP_403_FORBIDDEN,
                )
            # Never request write scope on installation tokens.
            perms_payload["pull_requests"] = "read"

        app_jwt = self.generate_app_jwt()
        endpoint = f"{self._settings.github_api_base_url}/app/installations/{installation_id}/access_tokens"
        try:
            client = await self._get_client()
            resp = await client.post(
                endpoint,
                json={"permissions": perms_payload},
                headers={
                    "Authorization": f"Bearer {app_jwt}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._sanitize_error(exc, app_jwt)
            raise AppError(
                message=f"Failed to mint GitHub installation token: {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        if resp.status_code >= 400:
            detail = self._sanitize_error(resp.text, app_jwt)
            raise AppError(
                message=f"GitHub installation token request failed (HTTP {resp.status_code}): {detail}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        body = resp.json()
        inst_token = str(body.get("token") or "").strip()
        if not inst_token:
            raise AppError(
                message="GitHub did not return an installation access token.",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        expires_at = _parse_github_datetime(body.get("expires_at"))
        return inst_token, expires_at

    async def _fetch_installation_repositories_live(
        self,
        *,
        user_token: str,
        installation: GitHubInstallation,
        max_pages: int = 5,
    ) -> list[GitHubRepositoryItem]:
        """Fetch read-only repositories accessible to user for one verified installation."""
        client = await self._get_client()
        collected: list[GitHubRepositoryItem] = []
        seen_ids: set[int] = set()

        for remote_page in range(1, max_pages + 1):
            endpoint = (
                f"{self._settings.github_api_base_url}"
                f"/user/installations/{installation.installation_id}/repositories"
                f"?per_page=100&page={remote_page}"
            )
            try:
                resp = await client.get(
                    endpoint,
                    headers={
                        "Authorization": f"Bearer {user_token}",
                        "Accept": "application/vnd.github+json",
                        "X-GitHub-Api-Version": GITHUB_API_VERSION,
                    },
                )
            except httpx.HTTPError as exc:
                err = self._sanitize_error(exc, user_token)
                raise AppError(
                    message=f"Failed to list GitHub installation repositories: {err}",
                    code="github_upstream_error",
                    status_code=status.HTTP_502_BAD_GATEWAY,
                ) from exc

            if resp.status_code == 401:
                raise AppError(
                    message="GitHub OAuth token expired or revoked. Please reconnect GitHub.",
                    code="github_token_unauthorized",
                    status_code=status.HTTP_401_UNAUTHORIZED,
                )
            if resp.status_code >= 400:
                detail = self._sanitize_error(resp.text, user_token)
                raise AppError(
                    message=f"GitHub repository listing failed (HTTP {resp.status_code}): {detail}",
                    code="github_upstream_error",
                    status_code=status.HTTP_502_BAD_GATEWAY,
                )

            body = resp.json() or {}
            repos = body.get("repositories") or []
            for repo in repos:
                repo_id = repo.get("id")
                if not isinstance(repo_id, int) or repo_id in seen_ids:
                    continue
                seen_ids.add(repo_id)
                owner_info = repo.get("owner") or {}
                raw_perms = dict(repo.get("permissions") or {})
                read_only_perms = {"pull": bool(raw_perms.get("pull", True))}
                collected.append(
                    GitHubRepositoryItem(
                        github_repo_id=repo_id,
                        name=str(repo.get("name") or ""),
                        full_name=str(repo.get("full_name") or ""),
                        owner_login=str(
                            owner_info.get("login") or installation.account_login
                        ),
                        is_private=bool(repo.get("private", False)),
                        default_branch=repo.get("default_branch"),
                        html_url=str(repo.get("html_url") or ""),
                        description=repo.get("description"),
                        language=repo.get("language"),
                        installation_id=installation.installation_id,
                        permissions=read_only_perms,
                    )
                )

            total_count = body.get("total_count")
            if len(repos) < 100 or (
                isinstance(total_count, int) and len(collected) >= total_count
            ):
                break

        return collected

    async def list_accessible_repositories_paginated(
        self,
        db: Session,
        user: User,
        *,
        installation_id: int | None = None,
        q: str | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[GitHubRepositoryItem], int]:
        """List, filter, and paginate read-only repositories across verified installations."""
        self._require_configured()
        connection = self._get_user_connection_or_error(db, user.id)
        user_token = self.decrypt_token(connection.encrypted_access_token)

        owned_installs = await self.get_user_installations(db, user, refresh=False)
        if not owned_installs:
            owned_installs = await self.get_user_installations(db, user, refresh=True)

        if installation_id is not None:
            owned_installs = [
                inst
                for inst in owned_installs
                if inst.installation_id == installation_id
            ]
            if not owned_installs:
                raise AppError(
                    message="GitHub installation not found or not accessible by this user.",
                    code="github_installation_not_found",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

        if not owned_installs:
            return [], 0

        items: list[GitHubRepositoryItem] = []
        seen_repo_ids: set[int] = set()
        for inst in owned_installs:
            inst_repos = await self._fetch_installation_repositories_live(
                user_token=user_token,
                installation=inst,
            )
            for item in inst_repos:
                if item.github_repo_id not in seen_repo_ids:
                    seen_repo_ids.add(item.github_repo_id)
                    items.append(item)

        query_text = q.strip().lower() if q and q.strip() else None
        if query_text:
            items = [
                item
                for item in items
                if query_text in item.full_name.lower()
                or query_text in item.name.lower()
                or (item.description and query_text in item.description.lower())
                or (item.language and query_text in item.language.lower())
            ]

        items.sort(key=lambda r: r.full_name.lower())
        total = len(items)
        start = (page - 1) * page_size
        end = start + page_size
        return items[start:end], total

    async def list_accessible_repositories(
        self,
        db: Session,
        user: User,
        *,
        installation_id: int | None = None,
    ) -> list[GitHubRepositoryItem]:
        """List read-only repositories accessible across the user's verified installations."""
        items, _ = await self.list_accessible_repositories_paginated(
            db,
            user,
            installation_id=installation_id,
            page=1,
            page_size=500,
        )
        return items

    def get_project_repository_link(
        self,
        db: Session,
        user: User,
        project_id: str,
    ) -> GitHubRepositoryLink | None:
        """Return the owned project's linked GitHub repository, or None if unlinked."""
        get_owned_project_or_404(db, project_id, user.id)
        return db.scalar(
            select(GitHubRepositoryLink).where(
                GitHubRepositoryLink.project_id == project_id,
                GitHubRepositoryLink.owner_id == user.id,
            )
        )

    async def link_project_repository(
        self,
        db: Session,
        user: User,
        *,
        project_id: str,
        installation_id: int,
        github_repo_id: int,
    ) -> GitHubRepositoryLink:
        """Verify ownership + live GitHub repo access, then atomically link to project."""
        self._require_configured()
        project = get_owned_project_or_404(db, project_id, user.id)

        existing_for_project = db.scalar(
            select(GitHubRepositoryLink).where(
                GitHubRepositoryLink.project_id == project.id
            )
        )
        if existing_for_project is not None:
            raise AppError(
                message=(
                    f"Project is already linked to '{existing_for_project.full_name}'. "
                    "Unlink the current repository before linking a new one."
                ),
                code="project_already_linked",
                status_code=status.HTTP_409_CONFLICT,
            )

        existing_for_repo = db.scalar(
            select(GitHubRepositoryLink).where(
                GitHubRepositoryLink.owner_id == user.id,
                GitHubRepositoryLink.github_repo_id == github_repo_id,
            )
        )
        if existing_for_repo is not None:
            raise AppError(
                message=(
                    f"Repository '{existing_for_repo.full_name}' is already linked "
                    "to another project in your workspace."
                ),
                code="repository_already_linked",
                status_code=status.HTTP_409_CONFLICT,
            )

        connection = self._get_user_connection_or_error(db, user.id)
        user_token = self.decrypt_token(connection.encrypted_access_token)

        owned_inst = db.scalar(
            select(GitHubInstallation).where(
                GitHubInstallation.owner_id == user.id,
                GitHubInstallation.installation_id == installation_id,
            )
        )
        if owned_inst is None:
            raise AppError(
                message="GitHub installation not found or not accessible by this user.",
                code="github_installation_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        # Verify live against GitHub that the user + installation actually have read access.
        live_repos = await self._fetch_installation_repositories_live(
            user_token=user_token,
            installation=owned_inst,
        )
        matched_repo = next(
            (r for r in live_repos if r.github_repo_id == github_repo_id),
            None,
        )
        if matched_repo is None:
            raise AppError(
                message="GitHub repository not found or not authorized under this installation.",
                code="github_repository_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        link = GitHubRepositoryLink(
            project_id=project.id,
            owner_id=user.id,
            installation_record_id=owned_inst.id,
            installation_id=owned_inst.installation_id,
            github_repo_id=matched_repo.github_repo_id,
            full_name=matched_repo.full_name,
            default_branch=matched_repo.default_branch,
            is_private=matched_repo.is_private,
            index_status="never_indexed",
        )
        db.add(link)
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                message="Repository link conflicts with an existing link for this project or repository.",
                code="repository_link_conflict",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc

        db.refresh(link)
        return link

    def unlink_project_repository(
        self,
        db: Session,
        user: User,
        project_id: str,
    ) -> None:
        """Delete only the GitHubRepositoryLink record without modifying project/memories."""
        get_owned_project_or_404(db, project_id, user.id)
        link = db.scalar(
            select(GitHubRepositoryLink).where(
                GitHubRepositoryLink.project_id == project_id,
                GitHubRepositoryLink.owner_id == user.id,
            )
        )
        if link is None:
            raise AppError(
                message="No GitHub repository is linked to this project.",
                code="github_link_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        db.execute(
            text("DELETE FROM code_chunks_fts WHERE project_id = :project_id"),
            {"project_id": project_id},
        )
        db.delete(link)
        db.commit()

    def disconnect_user(self, db: Session, user: User) -> tuple[int, int]:
        """Remove stored GitHub OAuth credentials, installations, and repo links for user."""
        db.execute(
            text("DELETE FROM code_chunks_fts WHERE owner_id = :owner_id"),
            {"owner_id": user.id},
        )
        removed_links = (
            db.execute(
                delete(GitHubRepositoryLink).where(
                    GitHubRepositoryLink.owner_id == user.id
                )
            ).rowcount
            or 0
        )
        removed_installs = (
            db.execute(
                delete(GitHubInstallation).where(
                    GitHubInstallation.owner_id == user.id
                )
            ).rowcount
            or 0
        )
        db.execute(
            delete(GitHubOAuthState).where(GitHubOAuthState.user_id == user.id)
        )
        db.execute(
            delete(GitHubConnection).where(GitHubConnection.user_id == user.id)
        )
        if user.external_identity_id and user.external_identity_id.startswith("github:"):
            user.external_identity_id = None
            db.add(user)
        db.commit()
        return int(removed_installs), int(removed_links)

    @staticmethod
    def _sanitize_repo_path(path: str | None, *, allow_empty: bool = True) -> str:
        raw = (path or "").strip()
        if "\x00" in raw or "\\" in raw:
            raise AppError(
                message="Repository path contains invalid characters.",
                code="invalid_repository_path",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        normalized = raw.strip("/")
        if not normalized:
            if allow_empty:
                return ""
            raise AppError(
                message="Repository file path is required.",
                code="invalid_repository_path",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        segments = [seg for seg in normalized.split("/") if seg]
        if any(seg in {".", ".."} for seg in segments):
            raise AppError(
                message="Path traversal segments are not allowed.",
                code="invalid_repository_path",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        return "/".join(segments)

    @staticmethod
    def _sanitize_git_ref(ref: str | None, default_branch: str | None) -> str:
        chosen = (ref or default_branch or "HEAD").strip()
        if (
            not chosen
            or len(chosen) > 200
            or any(c.isspace() for c in chosen)
            or ".." in chosen
            or any(bad in chosen for bad in ("?", "#", "\\", "\x00"))
        ):
            raise AppError(
                message="Invalid repository branch or ref name.",
                code="invalid_git_ref",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        return chosen

    @staticmethod
    def _detect_language(path: str) -> str | None:
        lower_name = path.rsplit("/", 1)[-1].lower()
        if lower_name in {"dockerfile", "makefile", "procfile"}:
            return lower_name
        suffix = Path(lower_name).suffix
        if suffix in EXTENSION_LANGUAGES:
            return EXTENSION_LANGUAGES[suffix]
        if lower_name.startswith(".") and lower_name in EXTENSION_LANGUAGES:
            return EXTENSION_LANGUAGES[lower_name]
        return None

    def _raise_for_github_api_error(
        self,
        resp: httpx.Response,
        *,
        secret_token: str,
        action_label: str,
        not_found_message: str = "Requested repository resource was not found on GitHub.",
    ) -> None:
        if resp.status_code < 400:
            return

        remaining = resp.headers.get("X-RateLimit-Remaining")
        reset_header = resp.headers.get("X-RateLimit-Reset")
        body_lower = resp.text.lower()
        if resp.status_code in {403, 429} and (
            remaining == "0" or "rate limit" in body_lower
        ):
            reset_hint = ""
            if reset_header and reset_header.isdigit():
                reset_dt = datetime.fromtimestamp(int(reset_header), tz=timezone.utc)
                reset_hint = f" Resets at {reset_dt.strftime('%Y-%m-%d %H:%M:%S UTC')}."
            raise AppError(
                message=f"GitHub API rate limit exceeded while {action_label}.{reset_hint}",
                code="github_rate_limited",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        if resp.status_code == 401:
            raise AppError(
                message="GitHub authorization expired or was revoked. Please reconnect GitHub.",
                code="github_token_unauthorized",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        if resp.status_code == 403:
            raise AppError(
                message=f"GitHub denied read-only access while {action_label}.",
                code="github_access_forbidden",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        if resp.status_code == 404:
            raise AppError(
                message=not_found_message,
                code="github_resource_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        detail = self._sanitize_error(resp.text, secret_token)
        raise AppError(
            message=f"GitHub API failed while {action_label} (HTTP {resp.status_code}): {detail}",
            code="github_upstream_error",
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    def _get_owned_project_link_or_error(
        self, db: Session, user: User, project_id: str
    ) -> GitHubRepositoryLink:
        link = self.get_project_repository_link(db, user, project_id)
        if link is None:
            raise AppError(
                message="No GitHub repository is linked to this project.",
                code="github_link_not_found",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return link

    async def get_project_repository_branches(
        self,
        db: Session,
        user: User,
        *,
        project_id: str,
    ) -> tuple[str | None, list[GitHubBranchItem]]:
        """List branches on an owned project's linked GitHub repository."""
        self._require_configured()
        link = self._get_owned_project_link_or_error(db, user, project_id)
        inst_token, _ = await self.create_ephemeral_installation_token(
            db, user, link.installation_id
        )

        endpoint = (
            f"{self._settings.github_api_base_url}"
            f"/repos/{link.full_name}/branches?per_page=100"
        )
        try:
            client = await self._get_client()
            resp = await client.get(
                endpoint,
                headers={
                    "Authorization": f"Bearer {inst_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._sanitize_error(exc, inst_token)
            raise AppError(
                message=f"Failed to list repository branches: {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        self._raise_for_github_api_error(
            resp,
            secret_token=inst_token,
            action_label="listing repository branches",
            not_found_message=f"Repository '{link.full_name}' was not found on GitHub.",
        )

        rows = resp.json() or []
        branches = [
            GitHubBranchItem(
                name=str(item.get("name") or ""),
                commit_sha=str((item.get("commit") or {}).get("sha") or ""),
                protected=bool(item.get("protected", False)),
            )
            for item in rows
            if item.get("name")
        ]
        branches.sort(
            key=lambda b: (0 if b.name == link.default_branch else 1, b.name.lower())
        )
        return link.default_branch, branches

    async def get_project_repository_tree(
        self,
        db: Session,
        user: User,
        *,
        project_id: str,
        path: str = "",
        ref: str | None = None,
    ) -> tuple[GitHubRepositoryLink, str, str, list[GitHubTreeEntry]]:
        """Browse a directory inside an owned project's linked repository."""
        self._require_configured()
        link = self._get_owned_project_link_or_error(db, user, project_id)
        clean_path = self._sanitize_repo_path(path, allow_empty=True)
        resolved_ref = self._sanitize_git_ref(ref, link.default_branch)

        inst_token, _ = await self.create_ephemeral_installation_token(
            db, user, link.installation_id
        )
        encoded_path = f"/{quote(clean_path, safe='/')}" if clean_path else ""
        endpoint = (
            f"{self._settings.github_api_base_url}"
            f"/repos/{link.full_name}/contents{encoded_path}"
            f"?ref={quote(resolved_ref, safe='')}"
        )
        try:
            client = await self._get_client()
            resp = await client.get(
                endpoint,
                headers={
                    "Authorization": f"Bearer {inst_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._sanitize_error(exc, inst_token)
            raise AppError(
                message=f"Failed to load repository directory: {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        self._raise_for_github_api_error(
            resp,
            secret_token=inst_token,
            action_label="loading repository contents",
            not_found_message=f"Path '{clean_path or '/'}' was not found at ref '{resolved_ref}'.",
        )

        payload = resp.json()
        if isinstance(payload, dict):
            raise AppError(
                message=f"Path '{clean_path}' points to a file rather than a directory.",
                code="path_is_not_directory",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if not isinstance(payload, list):
            raise AppError(
                message="Unexpected response format from GitHub contents API.",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        entries = [
            GitHubTreeEntry(
                name=str(item.get("name") or ""),
                path=str(item.get("path") or ""),
                entry_type=str(item.get("type") or "file"),
                size=int(item.get("size") or 0),
                sha=str(item.get("sha") or ""),
                html_url=item.get("html_url"),
            )
            for item in payload
            if item.get("name") and item.get("path")
        ]
        entries.sort(
            key=lambda e: (0 if e.entry_type == "dir" else 1, e.name.lower())
        )
        return link, resolved_ref, clean_path, entries

    async def get_project_repository_file(
        self,
        db: Session,
        user: User,
        *,
        project_id: str,
        path: str,
        ref: str | None = None,
    ) -> GitHubFileResponse:
        """Read-only source file viewer with large-file and binary-file safeguards."""
        self._require_configured()
        link = self._get_owned_project_link_or_error(db, user, project_id)
        clean_path = self._sanitize_repo_path(path, allow_empty=False)
        resolved_ref = self._sanitize_git_ref(ref, link.default_branch)

        inst_token, _ = await self.create_ephemeral_installation_token(
            db, user, link.installation_id
        )
        endpoint = (
            f"{self._settings.github_api_base_url}"
            f"/repos/{link.full_name}/contents/{quote(clean_path, safe='/')}"
            f"?ref={quote(resolved_ref, safe='')}"
        )
        try:
            client = await self._get_client()
            resp = await client.get(
                endpoint,
                headers={
                    "Authorization": f"Bearer {inst_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._sanitize_error(exc, inst_token)
            raise AppError(
                message=f"Failed to load repository file: {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        self._raise_for_github_api_error(
            resp,
            secret_token=inst_token,
            action_label="loading repository file",
            not_found_message=f"File '{clean_path}' was not found at ref '{resolved_ref}'.",
        )

        payload = resp.json()
        if isinstance(payload, list):
            raise AppError(
                message=f"Path '{clean_path}' is a directory. Use directory browsing instead.",
                code="path_is_directory",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if not isinstance(payload, dict):
            raise AppError(
                message="Unexpected file response format from GitHub contents API.",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        entry_type = str(payload.get("type") or "file")
        file_name = str(payload.get("name") or clean_path.rsplit("/", 1)[-1])
        file_sha = str(payload.get("sha") or "")
        file_size = int(payload.get("size") or 0)
        encoding = payload.get("encoding")
        html_url = payload.get("html_url")
        language = self._detect_language(clean_path)

        if entry_type != "file":
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=file_size,
                encoding=encoding,
                language=language,
                viewable=False,
                unsupported_reason=f"Unsupported repository entry type '{entry_type}'. Only regular files can be previewed.",
                html_url=html_url,
            )

        suffix = Path(file_name.lower()).suffix
        if suffix in BINARY_EXTENSIONS:
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=file_size,
                encoding=encoding,
                language=None,
                is_binary=True,
                viewable=False,
                unsupported_reason=f"Binary file format ({suffix}) cannot be rendered as source text.",
                html_url=html_url,
            )

        if file_size > MAX_EXPLORER_FILE_BYTES or encoding == "none":
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=file_size,
                encoding=encoding,
                language=language,
                is_too_large=True,
                viewable=False,
                unsupported_reason=(
                    f"File size ({file_size:,} bytes) exceeds the "
                    f"{MAX_EXPLORER_FILE_BYTES // 1024} KB read-only preview limit."
                ),
                html_url=html_url,
            )

        raw_content = payload.get("content")
        if raw_content is None:
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=file_size,
                encoding=encoding,
                language=language,
                viewable=False,
                unsupported_reason="GitHub did not include inline text content for this file.",
                html_url=html_url,
            )

        if encoding not in {None, "base64"}:
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=file_size,
                encoding=str(encoding),
                language=language,
                viewable=False,
                unsupported_reason=f"Unsupported content encoding '{encoding}'.",
                html_url=html_url,
            )

        try:
            decoded_bytes = base64.b64decode(raw_content, validate=False)
        except Exception:
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=file_size,
                encoding=encoding,
                language=language,
                is_binary=True,
                viewable=False,
                unsupported_reason="File payload could not be decoded safely.",
                html_url=html_url,
            )

        if len(decoded_bytes) > MAX_EXPLORER_FILE_BYTES:
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=len(decoded_bytes),
                encoding=encoding,
                language=language,
                is_too_large=True,
                viewable=False,
                unsupported_reason=(
                    f"Decoded file size ({len(decoded_bytes):,} bytes) exceeds the "
                    f"{MAX_EXPLORER_FILE_BYTES // 1024} KB preview limit."
                ),
                html_url=html_url,
            )

        if b"\x00" in decoded_bytes:
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=file_size,
                encoding=encoding,
                language=None,
                is_binary=True,
                viewable=False,
                unsupported_reason="Binary content detected (NUL bytes present).",
                html_url=html_url,
            )

        try:
            text_content = decoded_bytes.decode("utf-8")
        except UnicodeDecodeError:
            return GitHubFileResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                ref=resolved_ref,
                path=clean_path,
                name=file_name,
                sha=file_sha,
                size=file_size,
                encoding=encoding,
                language=None,
                is_binary=True,
                viewable=False,
                unsupported_reason="Non-UTF-8 or binary file cannot be displayed cleanly as text.",
                html_url=html_url,
            )

        line_count = text_content.count("\n") + (1 if text_content and not text_content.endswith("\n") else 0)
        return GitHubFileResponse(
            project_id=link.project_id,
            full_name=link.full_name,
            ref=resolved_ref,
            path=clean_path,
            name=file_name,
            sha=file_sha,
            size=file_size,
            encoding=encoding,
            language=language,
            is_binary=False,
            is_too_large=False,
            viewable=True,
            unsupported_reason=None,
            content=text_content,
            line_count=line_count,
            html_url=html_url,
        )
