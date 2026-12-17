"""Swappable LLM provider abstraction and OpenAI-compatible HTTP client."""

import asyncio
import json
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

import httpx

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

BEARER_PATTERN = re.compile(r"Bearer\s+[A-Za-z0-9._\-]+", re.IGNORECASE)
JSON_FENCE_PATTERN = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)

GROQ_DEFAULT_BASE_URL = "https://api.groq.com/openai/v1"
OPENAI_DEFAULT_BASE_URL = "https://api.openai.com/v1"


@dataclass(frozen=True)
class LLMHealthStatus:
    """Non-secret configuration and readiness status for the configured LLM provider."""

    enabled: bool
    configured: bool
    provider: str
    model: str
    status: Literal["ready", "unconfigured", "disabled"]
    missing_config: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class LLMCompletionResult:
    """Normalized structured completion outcome from an LLM provider."""

    success: bool
    parsed_json: dict[str, Any] | None = None
    raw_content: str = ""
    provider: str = ""
    model: str = ""
    error: str | None = None
    unconfigured: bool = False


class LLMProvider(Protocol):
    """Protocol allowing DEVRECALL's AI agent to swap LLM providers cleanly."""

    @property
    def is_enabled(self) -> bool: ...

    @property
    def is_configured(self) -> bool: ...

    @property
    def provider_name(self) -> str: ...

    @property
    def model_name(self) -> str: ...

    def get_status(self) -> LLMHealthStatus: ...

    async def acomplete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> LLMCompletionResult: ...

    async def aclose(self) -> None: ...


def _sanitize_llm_error(value: str | Exception, api_key: str | None) -> str:
    """Remove secret API keys or Bearer tokens from LLM error strings."""
    raw = str(value).strip() or type(value).__name__
    if api_key:
        raw = raw.replace(api_key, "[REDACTED]")
    raw = BEARER_PATTERN.sub("Bearer [REDACTED]", raw)
    return raw[:300]


def _extract_json_object(content: str) -> dict[str, Any]:
    """Parse strict JSON or strip markdown fences before parsing a JSON object."""
    cleaned = content.strip()
    if not cleaned:
        raise ValueError("LLM returned an empty response.")

    if cleaned.startswith("```"):
        cleaned = JSON_FENCE_PATTERN.sub("", cleaned).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end == -1 or end <= start:
            raise ValueError("LLM response did not contain a valid JSON object.") from None
        parsed = json.loads(cleaned[start : end + 1])

    if not isinstance(parsed, dict):
        raise ValueError("LLM JSON response root must be a JSON object.")
    return parsed


def resolve_llm_base_url(settings: Settings) -> str:
    """Resolve effective OpenAI-compatible base URL (supporting Groq defaults cleanly)."""
    if (
        settings.llm_provider == "groq"
        and settings.llm_base_url == OPENAI_DEFAULT_BASE_URL
    ):
        return GROQ_DEFAULT_BASE_URL
    return settings.llm_base_url


class OpenAICompatibleLLMProvider:
    """OpenAI-compatible /chat/completions provider (supports OpenAI, Groq, etc.)."""

    def __init__(
        self,
        settings: Settings | None = None,
        http_client_factory: Callable[[Settings], httpx.AsyncClient] | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._http_client_factory = http_client_factory
        self._client: httpx.AsyncClient | None = None
        self._lock = asyncio.Lock()

    def _secret_api_key(self) -> str | None:
        secret = self._settings.llm_api_key
        if secret is None:
            return None
        value = secret.get_secret_value().strip()
        return value or None

    @property
    def is_enabled(self) -> bool:
        return self._settings.llm_enabled

    @property
    def is_configured(self) -> bool:
        return self.is_enabled and self._secret_api_key() is not None

    @property
    def provider_name(self) -> str:
        return self._settings.llm_provider

    @property
    def model_name(self) -> str:
        return self._settings.llm_model

    def get_status(self) -> LLMHealthStatus:
        """Report non-secret LLM provider enablement and required missing variables."""
        missing: list[str] = []
        if not self._settings.llm_enabled:
            missing.append("LLM_ENABLED=true")
        if self._secret_api_key() is None:
            missing.append("LLM_API_KEY")

        if not self._settings.llm_enabled:
            status: Literal["ready", "unconfigured", "disabled"] = "disabled"
        elif missing:
            status = "unconfigured"
        else:
            status = "ready"

        return LLMHealthStatus(
            enabled=self._settings.llm_enabled,
            configured=not missing,
            provider=self._settings.llm_provider,
            model=self._settings.llm_model,
            status=status,
            missing_config=missing,
        )

    async def _get_client(self) -> httpx.AsyncClient:
        if self._client is not None:
            return self._client

        async with self._lock:
            if self._client is None:
                if self._http_client_factory is not None:
                    self._client = self._http_client_factory(self._settings)
                else:
                    self._client = httpx.AsyncClient(
                        timeout=self._settings.llm_timeout_seconds,
                        headers={
                            "Content-Type": "application/json",
                            "User-Agent": f"devrecall-backend/{self._settings.app_version}",
                        },
                    )
        return self._client

    async def aclose(self) -> None:
        """Close the shared async HTTP client cleanly."""
        async with self._lock:
            client = self._client
            self._client = None
        if client is not None:
            try:
                await client.aclose()
            except Exception as exc:
                logger.warning(
                    "Error closing LLM HTTP client: %s",
                    _sanitize_llm_error(exc, self._secret_api_key()),
                )

    async def acomplete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> LLMCompletionResult:
        """Request a structured JSON completion from an OpenAI-compatible endpoint."""
        status_info = self.get_status()
        if not status_info.configured:
            missing_str = ", ".join(status_info.missing_config)
            return LLMCompletionResult(
                success=False,
                provider=self.provider_name,
                model=self.model_name,
                error=(
                    "LLM provider is not configured for live analysis. "
                    f"Set backend environment variables: {missing_str}."
                ),
                unconfigured=True,
            )

        api_key = self._secret_api_key()
        assert api_key is not None  # Guaranteed by status_info.configured.

        endpoint = f"{resolve_llm_base_url(self._settings)}/chat/completions"
        payload: dict[str, Any] = {
            "model": self._settings.llm_model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": (
                self._settings.llm_temperature
                if temperature is None
                else temperature
            ),
            "max_tokens": (
                self._settings.llm_max_tokens if max_tokens is None else max_tokens
            ),
            "response_format": {"type": "json_object"},
        }
        headers = {"Authorization": f"Bearer {api_key}"}

        try:
            client = await self._get_client()
            resp = await client.post(endpoint, json=payload, headers=headers)

            # Fallback once without response_format if a third-party gateway rejects it.
            if resp.status_code == 400 and "response_format" in resp.text.lower():
                payload_without_format = dict(payload)
                payload_without_format.pop("response_format", None)
                resp = await client.post(
                    endpoint, json=payload_without_format, headers=headers
                )

            if resp.status_code >= 400:
                detail = _sanitize_llm_error(resp.text, api_key)
                return LLMCompletionResult(
                    success=False,
                    provider=self.provider_name,
                    model=self.model_name,
                    error=f"LLM provider HTTP {resp.status_code}: {detail}",
                )

            body = resp.json()
            choices = body.get("choices") or []
            if not choices:
                return LLMCompletionResult(
                    success=False,
                    provider=self.provider_name,
                    model=self.model_name,
                    error="LLM provider returned no completion choices.",
                )
            content = str((choices[0].get("message") or {}).get("content") or "")
            parsed = _extract_json_object(content)
            return LLMCompletionResult(
                success=True,
                parsed_json=parsed,
                raw_content=content,
                provider=str(self.provider_name),
                model=str(body.get("model") or self.model_name),
            )
        except (httpx.HTTPError, ValueError) as exc:
            err = _sanitize_llm_error(exc, api_key)
            logger.warning("LLM completion failed (%s): %s", self.provider_name, err)
            return LLMCompletionResult(
                success=False,
                provider=self.provider_name,
                model=self.model_name,
                error=f"LLM request failed: {err}",
            )
