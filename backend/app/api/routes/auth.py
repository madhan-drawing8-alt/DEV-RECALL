"""Authentication routes for registration, login, logout, and session check."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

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
    LoginRequest,
    LogoutResponse,
    RegisterRequest,
    UserResponse,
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
