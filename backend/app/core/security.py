"""Password hashing, HS256 JWT tokens, and authenticated session dependencies."""

import base64
import hashlib
import hmac
import json
import os
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import Depends, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.db.session import get_db
from app.models.auth_session import AuthSession
from app.models.user import User

PBKDF2_ALGORITHM = "sha256"
PBKDF2_ITERATIONS = 600_000
SALT_BYTES = 16

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a plain-text password using PBKDF2-HMAC-SHA256 with a random salt."""
    salt = os.urandom(SALT_BYTES)
    digest = hashlib.pbkdf2_hmac(
        PBKDF2_ALGORITHM,
        password.encode("utf-8"),
        salt,
        PBKDF2_ITERATIONS,
    )
    salt_b64 = base64.urlsafe_b64encode(salt).decode("ascii")
    digest_b64 = base64.urlsafe_b64encode(digest).decode("ascii")
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt_b64}${digest_b64}"


def verify_password(plain_password: str, stored_hash: str | None) -> bool:
    """Verify a plain-text password against a stored PBKDF2 hash."""
    if not stored_hash:
        return False
    parts = stored_hash.split("$")
    if len(parts) != 4 or parts[0] != "pbkdf2_sha256":
        return False

    try:
        iterations = int(parts[1])
        salt = base64.urlsafe_b64decode(parts[2].encode("ascii"))
        expected_digest = base64.urlsafe_b64decode(parts[3].encode("ascii"))
    except (ValueError, TypeError):
        return False

    computed_digest = hashlib.pbkdf2_hmac(
        PBKDF2_ALGORITHM,
        plain_password.encode("utf-8"),
        salt,
        iterations,
    )
    return hmac.compare_digest(computed_digest, expected_digest)


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    padding = "=" * (-len(segment) % 4)
    return base64.urlsafe_b64decode((segment + padding).encode("ascii"))


def create_access_token(
    *,
    subject: str,
    session_id: str,
    settings: Settings,
    expires_delta: timedelta | None = None,
) -> tuple[str, datetime]:
    """Create a signed HS256 JWT access token bound to an auth_sessions record."""
    if settings.jwt_algorithm != "HS256":
        raise AppError(
            message="Unsupported JWT signing algorithm configured.",
            code="auth_configuration_error",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    now = datetime.now(timezone.utc)
    expire_at = now + (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=settings.access_token_expire_minutes)
    )

    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": subject,
        "jti": session_id,
        "iat": int(now.timestamp()),
        "exp": int(expire_at.timestamp()),
    }

    encoded_header = _b64url_encode(
        json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    encoded_payload = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    signing_input = f"{encoded_header}.{encoded_payload}".encode("ascii")
    signature = hmac.new(
        settings.jwt_secret_key.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()
    token = f"{encoded_header}.{encoded_payload}.{_b64url_encode(signature)}"
    return token, expire_at


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    """Verify signature and expiration of an HS256 JWT access token."""
    parts = token.split(".")
    if len(parts) != 3:
        raise AppError(
            message="Invalid authentication token.",
            code="invalid_token",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    encoded_header, encoded_payload, encoded_signature = parts
    try:
        header = json.loads(_b64url_decode(encoded_header))
        payload = json.loads(_b64url_decode(encoded_payload))
        provided_sig = _b64url_decode(encoded_signature)
    except (ValueError, TypeError, json.JSONDecodeError) as exc:
        raise AppError(
            message="Invalid authentication token.",
            code="invalid_token",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    if header.get("alg") != "HS256" or header.get("typ") != "JWT":
        raise AppError(
            message="Invalid authentication token.",
            code="invalid_token",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    signing_input = f"{encoded_header}.{encoded_payload}".encode("ascii")
    expected_sig = hmac.new(
        settings.jwt_secret_key.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()

    if not hmac.compare_digest(provided_sig, expected_sig):
        raise AppError(
            message="Invalid authentication token.",
            code="invalid_token",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    exp = payload.get("exp")
    if not isinstance(exp, int) or exp < int(datetime.now(timezone.utc).timestamp()):
        raise AppError(
            message="Authentication token has expired.",
            code="token_expired",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    if not payload.get("sub") or not payload.get("jti"):
        raise AppError(
            message="Invalid authentication token claims.",
            code="invalid_token",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    return payload


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_current_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> tuple[User, AuthSession]:
    """Resolve and validate the current authenticated user and active session."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(
            message="Authentication required.",
            code="authentication_required",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    payload = decode_access_token(credentials.credentials, settings)
    user_id = str(payload["sub"])
    session_id = str(payload["jti"])

    session_record = db.get(AuthSession, session_id)
    if session_record is None or session_record.user_id != user_id:
        raise AppError(
            message="Session not found or no longer valid.",
            code="invalid_session",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    if session_record.revoked_at is not None:
        raise AppError(
            message="Session has been logged out.",
            code="session_revoked",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    if _normalize_utc(session_record.expires_at) < datetime.now(timezone.utc):
        raise AppError(
            message="Session has expired.",
            code="session_expired",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    user = db.get(User, user_id)
    if user is None or not user.is_active:
        raise AppError(
            message="User account is unavailable.",
            code="inactive_user",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    return user, session_record


def get_current_user(
    session_bundle: tuple[User, AuthSession] = Depends(get_current_session),
) -> User:
    """Return the authenticated User from the validated session."""
    return session_bundle[0]
