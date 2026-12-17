"""Shared pytest configuration ensuring isolated Hindsight defaults during unit tests."""

import pytest

from app.core.config import get_settings


@pytest.fixture(autouse=True)
def _disable_live_hindsight_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    """Prevent test suites from hitting Hindsight Cloud or live LLMs unless mocked."""
    monkeypatch.setenv("HINDSIGHT_ENABLED", "false")
    monkeypatch.delenv("HINDSIGHT_API_KEY", raising=False)
    monkeypatch.setenv("LLM_ENABLED", "false")
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()
