"""Main FastAPI application entry point for DEVRECALL."""

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import install_access_log_filters
from app.db.session import SessionLocal, get_db, init_db
from app.services.email import EmailDeliveryService
from app.services.github import GitHubService
from app.services.hindsight import HindsightService
from app.services.hindsight_sync import HindsightSyncWorker
from app.services.llm import OpenAICompatibleLLMProvider


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    """Initialize SQLite tables on startup and close shared service clients on shutdown."""
    install_access_log_filters()
    init_db()
    settings = get_settings()
    hindsight_service = HindsightService(settings=settings)
    llm_provider = OpenAICompatibleLLMProvider(settings=settings)
    github_service = GitHubService(settings=settings)
    email_service = EmailDeliveryService(settings=settings)
    sync_worker = HindsightSyncWorker(
        session_factory=SessionLocal,
        hindsight_service=hindsight_service,
        settings=settings,
    )
    application.state.hindsight_service = hindsight_service
    application.state.hindsight_sync_worker = sync_worker
    application.state.llm_provider = llm_provider
    application.state.github_service = github_service
    application.state.email_service = email_service

    should_start_worker = (
        settings.hindsight_enabled
        and settings.hindsight_sync_worker_enabled
        and "PYTEST_CURRENT_TEST" not in os.environ
        and get_db not in application.dependency_overrides
    )
    if should_start_worker:
        sync_worker.start()

    try:
        yield
    finally:
        await sync_worker.stop()
        await github_service.aclose()
        await llm_provider.aclose()
        await hindsight_service.aclose()


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    install_access_log_filters()
    settings = get_settings()

    application = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="DEVRECALL persistent engineering memory platform API.",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(application)
    application.include_router(api_router, prefix=settings.api_prefix)

    @application.get("/", tags=["root"])
    def read_root() -> dict[str, str]:
        return {
            "service": settings.app_name,
            "version": settings.app_version,
            "health": f"{settings.api_prefix}/health",
            "docs": "/docs",
        }

    return application


app = create_app()
