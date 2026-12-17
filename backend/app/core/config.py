"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import Annotated, Literal
from urllib.parse import urlparse

from pydantic import SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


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

    # LLM provider integration settings for the AI Engineering Agent (backend-only).
    llm_enabled: bool = False
    llm_provider: Literal["openai_compatible", "groq"] = "openai_compatible"
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: SecretStr | None = None
    llm_model: str = "gpt-4o-mini"
    llm_timeout_seconds: float = 30.0
    llm_temperature: float = 0.2
    llm_max_tokens: int = 1600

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


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
