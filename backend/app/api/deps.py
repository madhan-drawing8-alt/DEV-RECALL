"""FastAPI dependency helpers for shared services."""

from fastapi import Depends, Request

from app.core.config import get_settings
from app.services.agent import AgentService
from app.services.code_index import CodeIndexService
from app.services.email import EmailDeliveryService
from app.services.github import GitHubService
from app.services.hindsight import HindsightService
from app.services.ingestion import IngestionService
from app.services.llm import LLMProvider, OpenAICompatibleLLMProvider
from app.services.normalizer import ExperienceNormalizer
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


def get_email_service(request: Request) -> EmailDeliveryService:
    """Return the application-scoped EmailDeliveryService instance."""
    service = getattr(request.app.state, "email_service", None)
    if service is None:
        service = EmailDeliveryService(settings=get_settings())
        request.app.state.email_service = service
    return service


def get_experience_normalizer(
    llm_provider: LLMProvider = Depends(get_llm_provider),
) -> ExperienceNormalizer:
    """Build an ExperienceNormalizer wired to the active LLMProvider."""
    return ExperienceNormalizer(llm_provider=llm_provider)


def get_ingestion_service(
    normalizer: ExperienceNormalizer = Depends(get_experience_normalizer),
    hindsight_service: HindsightService = Depends(get_hindsight_service),
    github_service: GitHubService = Depends(get_github_service),
    pr_service: PullRequestIntelligenceService = Depends(get_pull_request_service),
) -> IngestionService:
    """Build an IngestionService wired to normalizer, PR service, GitHub, and Hindsight outbox."""
    return IngestionService(
        normalizer=normalizer,
        hindsight_service=hindsight_service,
        github_service=github_service,
        pr_service=pr_service,
        settings=get_settings(),
    )
