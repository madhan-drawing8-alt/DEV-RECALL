"""FastAPI dependency helpers for shared services."""

from fastapi import Depends, Request

from app.core.config import get_settings
from app.services.agent import AgentService
from app.services.code_index import CodeIndexService
from app.services.github import GitHubService
from app.services.hindsight import HindsightService
from app.services.llm import LLMProvider, OpenAICompatibleLLMProvider
from app.services.pull_request import PullRequestIntelligenceService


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


def get_github_service(request: Request) -> GitHubService:
    """Return the application-scoped GitHubService instance."""
    service = getattr(request.app.state, "github_service", None)
    if service is None:
        service = GitHubService(settings=get_settings())
        request.app.state.github_service = service
    return service


def get_code_index_service(
    github_service: GitHubService = Depends(get_github_service),
) -> CodeIndexService:
    """Build a CodeIndexService bound to the application's GitHubService."""
    return CodeIndexService(github_service=github_service)


def get_agent_service(
    hindsight_service: HindsightService = Depends(get_hindsight_service),
    llm_provider: LLMProvider = Depends(get_llm_provider),
    code_index_service: CodeIndexService = Depends(get_code_index_service),
) -> AgentService:
    """Build an AgentService wired to Hindsight, LLM, and SQLite code index services."""
    return AgentService(
        hindsight_service=hindsight_service,
        llm_provider=llm_provider,
        code_index_service=code_index_service,
    )


def get_pull_request_service(
    github_service: GitHubService = Depends(get_github_service),
    agent_service: AgentService = Depends(get_agent_service),
) -> PullRequestIntelligenceService:
    """Build a PullRequestIntelligenceService wired to GitHub + Dual Retrieval Agent."""
    return PullRequestIntelligenceService(
        github_service=github_service,
        agent_service=agent_service,
    )
