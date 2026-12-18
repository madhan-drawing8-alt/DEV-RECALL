"""Shared pytest configuration ensuring isolated Hindsight defaults during unit tests."""

import pytest

from app.core.config import get_settings


@pytest.fixture(autouse=True)
def _disable_live_hindsight_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    """Prevent test suites from hitting external Hindsight, LLM, or GitHub APIs."""
    monkeypatch.setenv("HINDSIGHT_ENABLED", "false")
    monkeypatch.delenv("HINDSIGHT_API_KEY", raising=False)
    monkeypatch.setenv("LLM_ENABLED", "false")
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.setenv("GITHUB_ENABLED", "false")
    monkeypatch.delenv("GITHUB_CLIENT_SECRET", raising=False)
    monkeypatch.delenv("GITHUB_APP_PRIVATE_KEY", raising=False)
    monkeypatch.delenv("GITHUB_TOKEN_ENCRYPTION_KEY", raising=False)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
