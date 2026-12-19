"""Pydantic schemas for user registration, login, and session responses."""

import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
USERNAME_REGEX = re.compile(r"^[a-zA-Z0-9_-]{3,50}$")


def validate_strong_password(value: str) -> str:
    """Validate password meets minimum length and character diversity requirements."""
    if not value.strip() or len(value) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if not any(ch.isalpha() for ch in value) or not any(ch.isdigit() for ch in value):
        raise ValueError(
            "Password must include at least one letter and one number."
        )
    return value


class RegisterRequest(BaseModel):
    """Payload for creating a new developer account."""

    email: str = Field(..., max_length=255)
    username: str = Field(..., min_length=3, max_length=50)
    full_name: str | None = Field(default=None, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_REGEX.match(normalized):
            raise ValueError("Enter a valid email address.")
        return normalized

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        cleaned = value.strip()
        if not USERNAME_REGEX.match(cleaned):
            raise ValueError(
                "Username must be 3-50 characters and use only letters, numbers, '-' or '_'."
            )
        return cleaned

    @field_validator("full_name")
    @classmethod
    def clean_full_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        return validate_strong_password(value)


class LoginRequest(BaseModel):
    """Payload for authenticating an existing user via email or username."""

    identifier: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)

    @field_validator("identifier")
    @classmethod
    def clean_identifier(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Email or username is required.")
        return cleaned


class UserResponse(BaseModel):
    """Public-safe representation of an authenticated user."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    email: str
    username: str
    full_name: str | None
    role: str
    is_active: bool
    created_at: datetime


class ProfileUpdateRequest(BaseModel):
    """Strict payload for updating the authenticated user's display name."""

    model_config = ConfigDict(extra="forbid")

    full_name: str = Field(..., min_length=2, max_length=100)

    @field_validator("full_name")
    @classmethod
    def validate_display_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("Display name must be at least 2 characters long.")
        if len(cleaned) > 100:
            raise ValueError("Display name must be 100 characters or fewer.")
        if any(ord(ch) < 32 for ch in cleaned):
            raise ValueError("Display name contains invalid control characters.")
        return cleaned


class AuthTokenResponse(BaseModel):
    """Response returned after successful registration or login."""

    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserResponse


class LogoutResponse(BaseModel):
    """Response returned after revoking the active login session."""

    message: str


class ForgotPasswordRequest(BaseModel):
    """Payload to request password recovery instructions."""

    email: str = Field(..., max_length=255)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not EMAIL_REGEX.match(normalized):
            raise ValueError("Enter a valid email address.")
        return normalized


class ForgotPasswordResponse(BaseModel):
    """Generic non-enumerating password reset request response."""

    message: str
    email_delivery_configured: bool
    delivery_notice: str


class ResetPasswordValidateRequest(BaseModel):
    """Payload to check whether a reset token is valid before submitting a password."""

    token: str = Field(..., min_length=1, max_length=256)

    @field_validator("token")
    @classmethod
    def clean_token(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Reset token is required.")
        return cleaned


class ResetPasswordValidateResponse(BaseModel):
    """Validation confirmation for an active password reset token."""

    valid: bool
    expires_at: datetime


class ResetPasswordRequest(BaseModel):
    """Payload to set a new password using a single-use reset token."""

    token: str = Field(..., min_length=1, max_length=256)
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("token")
    @classmethod
    def clean_token(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Reset token is required.")
        return cleaned

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return validate_strong_password(value)


class ChangePasswordRequest(BaseModel):
    """Payload for an authenticated user changing their password."""

    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("current_password")
    @classmethod
    def clean_current_password(cls, value: str) -> str:
        if not value:
            raise ValueError("Current password is required.")
        return value

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value: str) -> str:
        return validate_strong_password(value)


class PasswordActionResponse(BaseModel):
    """Confirmation after password reset or password change."""

    message: str
    sessions_revoked: int
