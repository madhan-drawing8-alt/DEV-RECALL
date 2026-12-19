"""Authentication routes for registration, login, logout, password recovery, and session check."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_email_service
from app.core.config import Settings, get_settings
from app.core.exceptions import AppError
from app.core.security import (
    create_access_token,
    get_current_session,
    get_current_user,
    hash_password,
    verify_password,
)
from app.db.session import get_db
from app.models.auth_session import AuthSession
from app.models.user import User
from app.schemas.auth import (
    AuthTokenResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    LogoutResponse,
    PasswordActionResponse,
    ProfileUpdateRequest,
    RegisterRequest,
    ResetPasswordRequest,
    ResetPasswordValidateRequest,
    ResetPasswordValidateResponse,
    UserResponse,
)
from app.services.email import EmailDeliveryService
from app.services.password_recovery import (
    change_authenticated_password,
    consume_reset_token_and_update_password,
    enforce_and_record_reset_rate_limit,
    issue_password_reset_token,
    validate_reset_token,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def _issue_session_token(
    db: Session,
    user: User,
    settings: Settings,
) -> AuthTokenResponse:
    session_record = AuthSession(
        user_id=user.id,
        expires_at=datetime.now(timezone.utc),
    )
    db.add(session_record)
    db.flush()

    token, expires_at = create_access_token(
        subject=user.id,
        session_id=session_record.id,
        settings=settings,
    )
    session_record.expires_at = expires_at
    db.commit()
    db.refresh(user)

    return AuthTokenResponse(
        access_token=token,
        expires_at=expires_at,
        user=UserResponse.model_validate(user),
    )


@router.post(
    "/register",
    response_model=AuthTokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new DEVRECALL user account",
)
def register(
    payload: RegisterRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    """Create a user with a salted PBKDF2 password hash and issue a login token."""
    existing_email = db.scalar(
        select(User).where(func.lower(User.email) == payload.email.lower())
    )
    if existing_email is not None:
        raise AppError(
            message="An account with this email already exists.",
            code="email_already_exists",
            status_code=status.HTTP_409_CONFLICT,
        )

    existing_username = db.scalar(
        select(User).where(func.lower(User.username) == payload.username.lower())
    )
    if existing_username is not None:
        raise AppError(
            message="This username is already taken.",
            code="username_already_exists",
            status_code=status.HTTP_409_CONFLICT,
        )

    user = User(
        email=payload.email,
        username=payload.username,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        role="developer",
        is_active=True,
    )
    db.add(user)
    db.flush()

    return _issue_session_token(db, user, settings)


@router.post(
    "/login",
    response_model=AuthTokenResponse,
    summary="Authenticate user and start a persistent login session",
)
def login(
    payload: LoginRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    """Verify credentials by email or username and return a Bearer JWT token."""
    lookup = payload.identifier.lower()
    user = db.scalar(
        select(User).where(
            or_(
                func.lower(User.email) == lookup,
                func.lower(User.username) == lookup,
            )
        )
    )

    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError(
            message="Invalid email/username or password.",
            code="invalid_credentials",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    if not user.is_active:
        raise AppError(
            message="This account is inactive.",
            code="inactive_user",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    return _issue_session_token(db, user, settings)


@router.post(
    "/logout",
    response_model=LogoutResponse,
    summary="Revoke the active authentication session",
)
def logout(
    session_bundle: tuple[User, AuthSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> LogoutResponse:
    """Invalidate the active session token in SQLite."""
    _, session_record = session_bundle
    session_record.revoked_at = datetime.now(timezone.utc)
    db.add(session_record)
    db.commit()
    return LogoutResponse(message="Logged out successfully.")


@router.get(
    "/me",
    response_model=UserResponse,
    summary="Return the currently authenticated user",
)
def get_me(current_user: User = Depends(get_current_user)) -> UserResponse:
    """Return profile details for the authenticated user."""
    return UserResponse.model_validate(current_user)


@router.patch(
    "/me",
    response_model=UserResponse,
    summary="Update display name for the currently authenticated user",
)
def update_me(
    payload: ProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserResponse:
    """Update only the authenticated user's display name (email and identity are immutable)."""
    current_user.full_name = payload.full_name
    db.add(current_user)
    db.commit()
    db.refresh(current_user)
    return UserResponse.model_validate(current_user)


def _extract_client_ip(request: Request) -> str | None:
    if request.client and request.client.host:
        return request.client.host
    return None


@router.post(
    "/forgot-password",
    response_model=ForgotPasswordResponse,
    summary="Request a password recovery token without enumerating accounts",
)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    email_service: EmailDeliveryService = Depends(get_email_service),
) -> ForgotPasswordResponse:
    """Create a single-use hashed reset token if an active account exists and send via SMTP if configured."""
    client_ip = _extract_client_ip(request)
    enforce_and_record_reset_rate_limit(
        db,
        settings=settings,
        email=payload.email,
        client_ip=client_ip,
    )

    user = db.scalar(
        select(User).where(func.lower(User.email) == payload.email.lower())
    )

    delivery_configured = email_service.is_configured
    if user is not None and user.is_active:
        raw_token = issue_password_reset_token(
            db,
            settings=settings,
            user=user,
            client_ip=client_ip,
        )
        if delivery_configured:
            email_service.send_password_reset_email(
                recipient_email=user.email,
                recipient_name=user.full_name or user.username,
                raw_token=raw_token,
                expire_minutes=settings.password_reset_token_expire_minutes,
            )

    delivery_notice = (
        "Check your email inbox (and spam folder) for the single-use password reset link."
        if delivery_configured
        else (
            "Email delivery is not configured on this server. Ask your workspace "
            "administrator to configure SMTP settings to deliver reset links."
        )
    )

    return ForgotPasswordResponse(
        message=(
            "If an active account with that email address exists, password reset "
            "instructions have been prepared."
        ),
        email_delivery_configured=delivery_configured,
        delivery_notice=delivery_notice,
    )


@router.post(
    "/reset-password/validate",
    response_model=ResetPasswordValidateResponse,
    summary="Validate whether a password reset token is active and unused",
)
def validate_password_reset_token(
    payload: ResetPasswordValidateRequest,
    db: Session = Depends(get_db),
) -> ResetPasswordValidateResponse:
    """Check whether a reset token exists, is unused, and has not expired."""
    record = validate_reset_token(db, payload.token)
    return ResetPasswordValidateResponse(
        valid=True,
        expires_at=record.expires_at,
    )


@router.post(
    "/reset-password",
    response_model=PasswordActionResponse,
    summary="Reset password using a single-use token and revoke active sessions",
)
def reset_password(
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db),
) -> PasswordActionResponse:
    """Consume a valid reset token, update PBKDF2 hash, and revoke all sessions."""
    revoked_count = consume_reset_token_and_update_password(
        db,
        raw_token=payload.token,
        new_password=payload.new_password,
    )
    return PasswordActionResponse(
        message=(
            "Your password has been reset and existing sessions were signed out. "
            "Sign in with your new password."
        ),
        sessions_revoked=revoked_count,
    )


@router.post(
    "/change-password",
    response_model=PasswordActionResponse,
    summary="Change password for the authenticated user and revoke other sessions",
)
def change_password(
    payload: ChangePasswordRequest,
    session_bundle: tuple[User, AuthSession] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> PasswordActionResponse:
    """Verify current password, update PBKDF2 hash, and revoke other active sessions."""
    current_user, current_session = session_bundle
    other_revoked = change_authenticated_password(
        db,
        user=current_user,
        current_session=current_session,
        current_password=payload.current_password,
        new_password=payload.new_password,
    )
    return PasswordActionResponse(
        message=(
            "Password updated successfully. Other active sessions have been signed out."
            if other_revoked > 0
            else "Password updated successfully."
        ),
        sessions_revoked=other_revoked,
    )
