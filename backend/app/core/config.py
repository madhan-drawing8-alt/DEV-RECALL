"""Application configuration loaded from environment variables."""

import os
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlparse

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


BACKEND_ROOT_DIR = Path(__file__).resolve().parents[2]


def resolve_sqlite_file_path(database_url: str) -> Path | None:
    """Resolve the filesystem Path for a file-backed SQLite SQLAlchemy URL."""
    cleaned = database_url.strip()
    if not cleaned.startswith("sqlite:///"):
        return None
    raw_path = cleaned[len("sqlite:///") :].split("?", 1)[0]
    if not raw_path or raw_path == ":memory:":
        return None
    path_obj = Path(raw_path)
    if not path_obj.is_absolute():
        path_obj = (BACKEND_ROOT_DIR / path_obj).resolve()
    else:
        path_obj = path_obj.resolve()
    return path_obj


def is_primary_devrecall_db_url(database_url: str) -> bool:
    """Return True if database_url points to the primary devrecall.db SQLite file."""
    resolved = resolve_sqlite_file_path(database_url)
    if resolved is not None:
        return resolved.name.lower() == "devrecall.db"
    return "devrecall.db" in database_url.lower()


def is_demo_db_url(database_url: str) -> bool:
    """Return True if database_url points to an explicitly named demo SQLite database."""
    resolved = resolve_sqlite_file_path(database_url)
    if resolved is not None:
        name = resolved.name.lower()
        return name == "demo.db" or name.startswith("demo_") or name.startswith("demo-")
    return False


def validate_runtime_database_settings(settings: "Settings") -> None:
    """Prevent accidental mixing of DEMO_MODE and primary devrecall.db data."""
    if settings.demo_mode and is_primary_devrecall_db_url(settings.database_url):
        raise RuntimeError(
            "DEMO_MODE=true cannot run against devrecall.db. "
            "Configure an isolated demo database such as DATABASE_URL=sqlite:///./demo.db."
        )
    if not settings.demo_mode and is_demo_db_url(settings.database_url):
        raise RuntimeError(
            "Refusing to start against a demo SQLite database without DEMO_MODE=true."
        )


class Settings(BaseSettings):
    """Runtime settings for the DEVRECALL backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "DEVRECALL API"
    app_version: str = "0.2.0"
    environment: str = "development"
    api_prefix: str = "/api"
    host: str = "127.0.0.1"
    port: int = 8000
    database_url: str = "sqlite:///./devrecall.db"
    cors_origins: Annotated[list[str], NoDecode] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    jwt_secret_key: str = "devrecall-local-dev-secret-change-in-production"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 1440

    # Hindsight memory integration settings (kept backend-only).
    hindsight_enabled: bool = False
    hindsight_base_url: str = "https://api.hindsight.vectorize.io"
    hindsight_api_key: SecretStr | None = None
    hindsight_recall_budget: Literal["low", "mid", "high"] = "low"
    hindsight_timeout_seconds: float = 10.0
    hindsight_sync_worker_enabled: bool = True
    hindsight_sync_poll_interval_seconds: float = 15.0
    hindsight_sync_max_attempts: int = 6
    hindsight_sync_base_backoff_seconds: float = 5.0
    hindsight_sync_max_backoff_seconds: float = 300.0
    hindsight_sync_lease_seconds: int = 60

    # LLM provider integration settings for the AI Engineering Agent (backend-only).
    llm_enabled: bool = False
    llm_provider: Literal["openai_compatible", "groq"] = "openai_compatible"
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: SecretStr | None = None
    llm_model: str = "gpt-4o-mini"
    llm_timeout_seconds: float = 30.0
    llm_temperature: float = 0.2
    llm_max_tokens: int = 1600

    # GitHub App integration settings (read-only repository access, backend-only).
    github_enabled: bool = False
    github_app_id: str | None = None
    github_app_slug: str | None = None
    github_client_id: str | None = None
    github_client_secret: SecretStr | None = None
    github_app_private_key: SecretStr | None = None
    github_app_private_key_path: str | None = None
    github_token_encryption_key: SecretStr | None = None
    github_oauth_redirect_uri: str = "http://127.0.0.1:8000/api/github/callback"
    github_frontend_return_url: str = "http://localhost:5173/settings"
    github_api_base_url: str = "https://api.github.com"
    github_web_base_url: str = "https://github.com"
    github_state_ttl_seconds: int = 600
    github_request_timeout_seconds: float = 15.0

    # Password recovery and optional SMTP email delivery settings (backend-only).
    email_enabled: bool = False
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_use_tls: bool = True
    email_from: str | None = None
    frontend_base_url: str = "http://localhost:5173"
    password_reset_token_expire_minutes: int = 30
    password_reset_rate_limit_max_attempts: int = 5
    password_reset_rate_limit_window_seconds: int = 900

    # Phase 6, 2K.2: Isolated synthetic demo workspace settings.
    demo_mode: bool = False
    demo_database_url: str = "sqlite:///./demo.db"
    demo_allow_hindsight_seeding: bool = False
    demo_bank_prefix: str = "devrecall-demo"

    # Phase 6, 2K.4A: Secure document ingestion limits (backend-only).
    document_upload_max_bytes: int = 10 * 1024 * 1024
    document_extracted_max_chars: int = 40000
    document_pdf_max_pages: int = 100

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: str | list[str]) -> list[str]:
        """Parse comma-separated CORS origins from env vars into a list."""
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @field_validator("hindsight_base_url")
    @classmethod
    def validate_hindsight_base_url(cls, value: str) -> str:
        """Validate that the Hindsight base URL uses http:// or https://."""
        cleaned = value.strip().rstrip("/")
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError(
                "HINDSIGHT_BASE_URL must be a valid http:// or https:// URL."
            )
        return cleaned

    @field_validator("hindsight_api_key", mode="before")
    @classmethod
    def normalize_hindsight_api_key(
        cls, value: SecretStr | str | None
    ) -> SecretStr | str | None:
        """Treat blank API key strings as None."""
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("hindsight_recall_budget", mode="before")
    @classmethod
    def normalize_recall_budget(cls, value: str) -> str:
        """Normalize recall budget values to lowercase."""
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("hindsight_timeout_seconds")
    @classmethod
    def validate_hindsight_timeout(cls, value: float) -> float:
        """Ensure Hindsight request timeout stays within a safe positive bound."""
        if value <= 0 or value > 300:
            raise ValueError(
                "HINDSIGHT_TIMEOUT_SECONDS must be greater than 0 and at most 300."
            )
        return value

    @field_validator("llm_provider", mode="before")
    @classmethod
    def normalize_llm_provider(cls, value: str) -> str:
        """Normalize LLM provider identifier."""
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("llm_base_url")
    @classmethod
    def validate_llm_base_url(cls, value: str) -> str:
        """Validate that LLM_BASE_URL uses http:// or https://."""
        cleaned = value.strip().rstrip("/")
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("LLM_BASE_URL must be a valid http:// or https:// URL.")
        return cleaned

    @field_validator("llm_api_key", mode="before")
    @classmethod
    def normalize_llm_api_key(
        cls, value: SecretStr | str | None
    ) -> SecretStr | str | None:
        """Treat blank LLM API key strings as None."""
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("llm_model")
    @classmethod
    def validate_llm_model(cls, value: str) -> str:
        """Ensure configured LLM model name is non-blank."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("LLM_MODEL must not be empty.")
        return cleaned

    @field_validator("llm_timeout_seconds")
    @classmethod
    def validate_llm_timeout(cls, value: float) -> float:
        """Ensure LLM request timeout stays within a safe positive bound."""
        if value <= 0 or value > 300:
            raise ValueError(
                "LLM_TIMEOUT_SECONDS must be greater than 0 and at most 300."
            )
        return value

    @field_validator("llm_temperature")
    @classmethod
    def validate_llm_temperature(cls, value: float) -> float:
        """Keep sampling temperature in a deterministic-leaning safe range."""
        if value < 0 or value > 1.5:
            raise ValueError("LLM_TEMPERATURE must be between 0.0 and 1.5.")
        return value

    @field_validator("llm_max_tokens")
    @classmethod
    def validate_llm_max_tokens(cls, value: int) -> int:
        """Keep response token budget bounded."""
        if value < 128 or value > 16384:
            raise ValueError("LLM_MAX_TOKENS must be between 128 and 16384.")
        return value

    @field_validator(
        "github_app_id",
        "github_app_slug",
        "github_client_id",
        "github_app_private_key_path",
        mode="before",
    )
    @classmethod
    def normalize_optional_github_str(cls, value: object) -> str | None:
        """Normalize blank optional GitHub config strings to None."""
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None

    @field_validator(
        "github_client_secret",
        "github_app_private_key",
        "github_token_encryption_key",
        mode="before",
    )
    @classmethod
    def normalize_optional_github_secret(
        cls, value: SecretStr | str | None
    ) -> SecretStr | str | None:
        """Treat blank GitHub secret strings as None."""
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator(
        "github_oauth_redirect_uri",
        "github_frontend_return_url",
        "github_api_base_url",
        "github_web_base_url",
    )
    @classmethod
    def validate_github_urls(cls, value: str) -> str:
        """Validate that configured GitHub URLs use http:// or https://."""
        cleaned = value.strip().rstrip("/")
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("GitHub URL settings must be valid http:// or https:// URLs.")
        return cleaned

    @field_validator("github_state_ttl_seconds")
    @classmethod
    def validate_github_state_ttl(cls, value: int) -> int:
        """Bound OAuth state lifetime between 60 seconds and 1 hour."""
        if value < 60 or value > 3600:
            raise ValueError(
                "GITHUB_STATE_TTL_SECONDS must be between 60 and 3600 seconds."
            )
        return value

    @field_validator("github_request_timeout_seconds")
    @classmethod
    def validate_github_timeout(cls, value: float) -> float:
        """Keep GitHub HTTP timeout in a safe positive range."""
        if value <= 0 or value > 120:
            raise ValueError(
                "GITHUB_REQUEST_TIMEOUT_SECONDS must be greater than 0 and at most 120."
            )
        return value

    @field_validator(
        "smtp_host",
        "smtp_username",
        "email_from",
        mode="before",
    )
    @classmethod
    def normalize_optional_email_str(cls, value: object) -> str | None:
        """Normalize blank optional email strings to None."""
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None

    @field_validator("smtp_password", mode="before")
    @classmethod
    def normalize_optional_smtp_password(
        cls, value: SecretStr | str | None
    ) -> SecretStr | str | None:
        """Treat blank SMTP password strings as None."""
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("smtp_port")
    @classmethod
    def validate_smtp_port(cls, value: int) -> int:
        """Validate TCP port range for SMTP server configuration."""
        if value < 1 or value > 65535:
            raise ValueError("SMTP_PORT must be between 1 and 65535.")
        return value

    @field_validator("frontend_base_url")
    @classmethod
    def validate_frontend_base_url(cls, value: str) -> str:
        """Validate FRONTEND_BASE_URL uses http:// or https://."""
        cleaned = value.strip().rstrip("/")
        parsed = urlparse(cleaned)
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("FRONTEND_BASE_URL must be a valid http:// or https:// URL.")
        return cleaned

    @field_validator("password_reset_token_expire_minutes")
    @classmethod
    def validate_reset_token_ttl(cls, value: int) -> int:
        """Keep password reset token TTL within 5 to 120 minutes."""
        if value < 5 or value > 120:
            raise ValueError(
                "PASSWORD_RESET_TOKEN_EXPIRE_MINUTES must be between 5 and 120."
            )
        return value

    @field_validator("password_reset_rate_limit_max_attempts")
    @classmethod
    def validate_reset_rate_limit_attempts(cls, value: int) -> int:
        """Ensure reset rate limit allows at least 1 attempt per window."""
        if value < 1 or value > 50:
            raise ValueError(
                "PASSWORD_RESET_RATE_LIMIT_MAX_ATTEMPTS must be between 1 and 50."
            )
        return value

    @field_validator("password_reset_rate_limit_window_seconds")
    @classmethod
    def validate_reset_rate_limit_window(cls, value: int) -> int:
        """Keep sliding rate-limit window within 60 seconds to 24 hours."""
        if value < 60 or value > 86400:
            raise ValueError(
                "PASSWORD_RESET_RATE_LIMIT_WINDOW_SECONDS must be between 60 and 86400."
            )
        return value

    @field_validator("hindsight_sync_poll_interval_seconds")
    @classmethod
    def validate_sync_poll_interval(cls, value: float) -> float:
        """Keep outbox poll interval within 0.1s to 3600s."""
        if value <= 0 or value > 3600:
            raise ValueError(
                "HINDSIGHT_SYNC_POLL_INTERVAL_SECONDS must be > 0 and <= 3600."
            )
        return value

    @field_validator("hindsight_sync_max_attempts")
    @classmethod
    def validate_sync_max_attempts(cls, value: int) -> int:
        """Bound maximum sync retry attempts per outbox job."""
        if value < 1 or value > 20:
            raise ValueError("HINDSIGHT_SYNC_MAX_ATTEMPTS must be between 1 and 20.")
        return value

    @field_validator("hindsight_sync_base_backoff_seconds")
    @classmethod
    def validate_sync_base_backoff(cls, value: float) -> float:
        """Keep base exponential backoff delay non-negative and bounded."""
        if value < 0 or value > 600:
            raise ValueError(
                "HINDSIGHT_SYNC_BASE_BACKOFF_SECONDS must be between 0 and 600."
            )
        return value

    @field_validator("hindsight_sync_max_backoff_seconds")
    @classmethod
    def validate_sync_max_backoff(cls, value: float) -> float:
        """Keep max exponential backoff cap between 1s and 24 hours."""
        if value < 1 or value > 86400:
            raise ValueError(
                "HINDSIGHT_SYNC_MAX_BACKOFF_SECONDS must be between 1 and 86400."
            )
        return value

    @field_validator("hindsight_sync_lease_seconds")
    @classmethod
    def validate_sync_lease_seconds(cls, value: int) -> int:
        """Keep worker job lease duration between 5s and 3600s."""
        if value < 5 or value > 3600:
            raise ValueError("HINDSIGHT_SYNC_LEASE_SECONDS must be between 5 and 3600.")
        return value

    @field_validator("demo_bank_prefix", mode="before")
    @classmethod
    def validate_demo_bank_prefix(cls, value: str | None) -> str:
        """Keep demo Hindsight bank prefix isolated from production devrecall-u-* banks."""
        cleaned = (value or "devrecall-demo").strip().lower().strip("-")
        if not cleaned or cleaned == "devrecall" or "demo" not in cleaned:
            return "devrecall-demo"
        return cleaned

    @field_validator("document_upload_max_bytes")
    @classmethod
    def validate_doc_upload_max_bytes(cls, value: int) -> int:
        """Keep document upload limit bounded between 1 KB and 50 MB."""
        if value < 1024 or value > 50 * 1024 * 1024:
            raise ValueError(
                "DOCUMENT_UPLOAD_MAX_BYTES must be between 1024 and 52428800."
            )
        return value

    @field_validator("document_extracted_max_chars")
    @classmethod
    def validate_doc_extracted_max_chars(cls, value: int) -> int:
        """Keep extracted text limit bounded between 500 and 250000 characters."""
        if value < 500 or value > 250_000:
            raise ValueError(
                "DOCUMENT_EXTRACTED_MAX_CHARS must be between 500 and 250000."
            )
        return value

    @field_validator("document_pdf_max_pages")
    @classmethod
    def validate_doc_pdf_max_pages(cls, value: int) -> int:
        """Keep PDF page scan limit bounded between 1 and 500."""
        if value < 1 or value > 500:
            raise ValueError("DOCUMENT_PDF_MAX_PAGES must be between 1 and 500.")
        return value

    @property
    def is_email_delivery_configured(self) -> bool:
        """Return True only when transactional SMTP delivery is enabled and configured."""
        return bool(self.email_enabled and self.smtp_host and self.email_from)


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    env_override = os.getenv("DEVRECALL_ENV_FILE")
    if env_override:
        return Settings(_env_file=env_override)
    return Settings()
