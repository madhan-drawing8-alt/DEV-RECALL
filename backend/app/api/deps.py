"""FastAPI dependency helpers for shared services."""

from fastapi import Request

from app.core.config import get_settings
from app.services.agent import AgentService
from app.services.github import GitHubService
from app.services.hindsight import HindsightService
from app.services.llm import LLMProvider, OpenAICompatibleLLMProvider


def get_hindsight_service(request: Request) -> HindsightService:
    """Return the application-scoped HindsightService instance."""
    service = getattr(request.app.state, "hindsight_service", None)
    if service is None:
        service = HindsightService(settings=get_settings())
        request.app.state.hindsight_service = service
    return service


def get_llm_provider(request: Request) -> LLMProvider:
    """Return the application-scoped LLMProvider instance."""
    provider = getattr(request.app.state, "llm_provider", None)
    if provider is None:
        provider = OpenAICompatibleLLMProvider(settings=get_settings())
        request.app.state.llm_provider = provider
    return provider


def get_agent_service(request: Request) -> AgentService:
    """Build or return an AgentService wired to the app's Hindsight & LLM services."""
    return AgentService(
        hindsight_service=get_hindsight_service(request),
        llm_provider=get_llm_provider(request),
    )


def get_github_service(request: Request) -> GitHubService:
    """Return the application-scoped GitHubService instance."""
    service = getattr(request.app.state, "github_service", None)
    if service is None:
        service = GitHubService(settings=get_settings())
        request.app.state.github_service = service
    return service
