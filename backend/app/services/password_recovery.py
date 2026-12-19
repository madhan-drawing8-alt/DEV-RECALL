"""Single-use password reset token management, rate limiting, and session revocation."""

from datetime import datetime, timedelta, timezone
import hashlib
import secrets

from fastapi import status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.exceptions import AppError
from app.core.security import hash_password, verify_password
from app.models.auth_session import AuthSession
from app.models.password_reset import PasswordResetAttempt, PasswordResetToken
from app.models.user import User


def _normalize_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def hash_reset_token(raw_token: str) -> str:
    """Compute the SHA-256 hex digest of a raw password reset token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def hash_rate_limit_key(scope: str, value: str) -> str:
    """Compute a non-reversible lookup digest for sliding-window rate limiting."""
    normalized = f"{scope}:{value.strip().lower()}"
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def enforce_and_record_reset_rate_limit(
    db: Session,
    *,
    settings: Settings,
    email: str,
    client_ip: str | None,
) -> None:
    """Enforce per-email and per-IP sliding-window rate limits before user lookup."""
    now = datetime.now(timezone.utc)
    window_start = now - timedelta(
        seconds=settings.password_reset_rate_limit_window_seconds
    )

    keys = [hash_rate_limit_key("email", email)]
    if client_ip:
        keys.append(hash_rate_limit_key("ip", client_ip))

    for key in keys:
        recent_count = (
            db.scalar(
                select(func.count())
                .select_from(PasswordResetAttempt)
                .where(
                    PasswordResetAttempt.lookup_key == key,
                    PasswordResetAttempt.created_at >= window_start,
                )
            )
            or 0
        )
        if recent_count >= settings.password_reset_rate_limit_max_attempts:
            raise AppError(
                message=(
                    "Too many password reset requests. Please wait a few minutes "
                    "before trying again."
                ),
                code="rate_limit_exceeded",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )

    for key in keys:
        db.add(PasswordResetAttempt(lookup_key=key))
    db.commit()


def issue_password_reset_token(
    db: Session,
    *,
    settings: Settings,
    user: User,
    client_ip: str | None,
) -> str:
    """Invalidate prior open reset tokens for user and store a new hashed token."""
    now = datetime.now(timezone.utc)
    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.invalidated_at.is_(None),
        )
        .values(invalidated_at=now)
    )

    raw_token = secrets.token_urlsafe(32)
    expires_at = now + timedelta(
        minutes=settings.password_reset_token_expire_minutes
    )
    record = PasswordResetToken(
        user_id=user.id,
        token_hash=hash_reset_token(raw_token),
        expires_at=expires_at,
        requested_ip=(client_ip[:64] if client_ip else None),
    )
    db.add(record)
    db.commit()
    return raw_token


def _invalid_reset_token_error() -> AppError:
    return AppError(
        message="This password reset token is invalid, expired, or has already been used.",
        code="invalid_or_expired_reset_token",
        status_code=status.HTTP_400_BAD_REQUEST,
    )


def validate_reset_token(db: Session, raw_token: str) -> PasswordResetToken:
    """Validate that a password reset token exists, is unused/active, and unexpired."""
    cleaned = raw_token.strip()
    if len(cleaned) < 16:
        raise _invalid_reset_token_error()

    token_digest = hash_reset_token(cleaned)
    record = db.scalar(
        select(PasswordResetToken).where(
            PasswordResetToken.token_hash == token_digest
        )
    )
    if record is None:
        raise _invalid_reset_token_error()

    now = datetime.now(timezone.utc)
    if (
        record.used_at is not None
        or record.invalidated_at is not None
        or _normalize_utc(record.expires_at) <= now
    ):
        raise _invalid_reset_token_error()

    user = db.get(User, record.user_id)
    if user is None or not user.is_active:
        raise _invalid_reset_token_error()

    return record


def revoke_user_sessions(
    db: Session,
    *,
    user_id: str,
    exclude_session_id: str | None = None,
) -> int:
    """Revoke active AuthSession rows for a user and return count affected."""
    now = datetime.now(timezone.utc)
    stmt = (
        update(AuthSession)
        .where(
            AuthSession.user_id == user_id,
            AuthSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    if exclude_session_id is not None:
        stmt = stmt.where(AuthSession.id != exclude_session_id)

    result = db.execute(stmt)
    return int(result.rowcount or 0)


def consume_reset_token_and_update_password(
    db: Session,
    *,
    raw_token: str,
    new_password: str,
) -> int:
    """Consume a valid single-use reset token, update password hash, and revoke sessions."""
    record = validate_reset_token(db, raw_token)
    user = db.get(User, record.user_id)
    if user is None or not user.is_active:
        raise _invalid_reset_token_error()

    now = datetime.now(timezone.utc)
    # Atomic single-use guard prevents concurrent double-spend of the same token.
    claimed = db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.id == record.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.invalidated_at.is_(None),
        )
        .values(used_at=now)
    )
    if (claimed.rowcount or 0) != 1:
        db.rollback()
        raise _invalid_reset_token_error()

    user.password_hash = hash_password(new_password)
    db.add(user)

    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.id != record.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.invalidated_at.is_(None),
        )
        .values(invalidated_at=now)
    )

    revoked_count = revoke_user_sessions(db, user_id=user.id)
    db.commit()
    return revoked_count


def change_authenticated_password(
    db: Session,
    *,
    user: User,
    current_session: AuthSession,
    current_password: str,
    new_password: str,
) -> int:
    """Verify current password, update PBKDF2 hash, and revoke other active sessions."""
    if not verify_password(current_password, user.password_hash):
        raise AppError(
            message="Current password is incorrect.",
            code="incorrect_current_password",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if current_password == new_password:
        raise AppError(
            message="New password must be different from your current password.",
            code="password_unchanged",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    now = datetime.now(timezone.utc)
    user.password_hash = hash_password(new_password)
    db.add(user)

    # Invalidate any open recovery tokens when user actively changes password.
    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.invalidated_at.is_(None),
        )
        .values(invalidated_at=now)
    )

    other_revoked = revoke_user_sessions(
        db,
        user_id=user.id,
        exclude_session_id=current_session.id,
    )
    db.commit()
    return other_revoked
