"""FastAPI routes for DEVRECALL Phase 4 AI Engineering Agent."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_agent_service
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.agent import (
    AgentAnalyzeRequest,
    AgentOutcomeRequest,
    AgentOutcomeStatus,
    AgentRunResponse,
    AgentStatusResponse,
    PaginatedAgentRunsResponse,
)
from app.services.agent import AgentService

router = APIRouter(prefix="/agent", tags=["agent"])


@router.get(
    "/status",
    response_model=AgentStatusResponse,
    summary="Check AI Engineering Agent LLM and Hindsight readiness",
)
async def get_agent_status(
    _: User = Depends(get_current_user),
    agent_service: AgentService = Depends(get_agent_service),
) -> AgentStatusResponse:
    """Report non-secret LLM provider and Hindsight configuration status."""
    return await agent_service.get_status()


@router.post(
    "/analyze",
    response_model=AgentRunResponse,
    summary="Analyze an engineering problem using Hindsight memories and LLM reasoning",
)
async def analyze_problem(
    payload: AgentAnalyzeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    agent_service: AgentService = Depends(get_agent_service),
) -> AgentRunResponse:
    """Run problem structuring, Hindsight memory recall, and evidence-backed analysis."""
    return await agent_service.analyze_problem(db, current_user, payload)


@router.get(
    "/runs",
    response_model=PaginatedAgentRunsResponse,
    summary="List authenticated user's past AI engineering agent runs",
)
def list_agent_runs(
    project_id: str | None = Query(default=None),
    outcome_status: AgentOutcomeStatus | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    agent_service: AgentService = Depends(get_agent_service),
) -> PaginatedAgentRunsResponse:
    """List paginated agent analysis runs owned by the current user."""
    return agent_service.list_runs(
        db,
        current_user,
        project_id=project_id,
        outcome_status=outcome_status,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/runs/{run_id}",
    response_model=AgentRunResponse,
    summary="Fetch a single owned AI engineering agent analysis run",
)
def get_agent_run(
    run_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    agent_service: AgentService = Depends(get_agent_service),
) -> AgentRunResponse:
    """Retrieve a single agent run owned by the authenticated user."""
    return agent_service.get_run(db, current_user, run_id)


@router.post(
    "/runs/{run_id}/outcome",
    response_model=AgentRunResponse,
    summary="Record developer outcome feedback and optionally persist memory to SQLite + Hindsight",
)
async def record_agent_outcome(
    run_id: str,
    payload: AgentOutcomeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    agent_service: AgentService = Depends(get_agent_service),
) -> AgentRunResponse:
    """Persist outcome confirmation and sync any learned memory to Hindsight."""
    return await agent_service.record_outcome(db, current_user, run_id, payload)
