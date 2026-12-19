"""Central API router aggregating modular route groups."""

from fastapi import APIRouter

from app.api.routes.agent import router as agent_router
from app.api.routes.auth import router as auth_router
from app.api.routes.code_index import (
    code_search_router,
    project_code_index_router,
)
from app.api.routes.dashboard import router as dashboard_router
from app.api.routes.experiences import router as experiences_router
from app.api.routes.github import (
    project_github_router,
    router as github_router,
)
from app.api.routes.health import router as health_router
from app.api.routes.ingestion import (
    candidate_ingestion_router,
    project_ingestion_router,
)
from app.api.routes.projects import router as projects_router
from app.api.routes.pull_requests import router as pull_requests_router
from app.api.routes.search import router as search_router
from app.api.routes.system import router as system_router

api_router = APIRouter()
api_router.include_router(health_router)
api_router.include_router(system_router)
api_router.include_router(auth_router)
api_router.include_router(projects_router)
api_router.include_router(experiences_router)
api_router.include_router(search_router)
api_router.include_router(dashboard_router)
api_router.include_router(agent_router)
api_router.include_router(github_router)
api_router.include_router(project_github_router)
api_router.include_router(project_code_index_router)
api_router.include_router(code_search_router)
api_router.include_router(pull_requests_router)
api_router.include_router(project_ingestion_router)
api_router.include_router(candidate_ingestion_router)
