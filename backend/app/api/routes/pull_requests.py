"""FastAPI routes for Milestone 6 Read-Only Pull Request Intelligence."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_pull_request_service
from app.api.routes.github import _translate_upstream_token_error
from app.core.exceptions import AppError
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.pull_request import (
    PullRequestAnalyzeRequest,
    PullRequestAnalyzeResponse,
    PullRequestDetailResponse,
    PullRequestListResponse,
)
from app.services.pull_request import PullRequestIntelligenceService

router = APIRouter(prefix="/projects", tags=["pull-requests"])


@router.get(
    "/{project_id}/github/pulls",
    response_model=PullRequestListResponse,
    summary="List accessible read-only pull requests for an owned project's linked repository",
)
async def list_project_pull_requests(
    project_id: str,
    state: str = Query(default="open", pattern="^(open|closed|all)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    pr_service: PullRequestIntelligenceService = Depends(get_pull_request_service),
) -> PullRequestListResponse:
    """List read-only pull requests using verified ephemeral installation permissions."""
    try:
        return await pr_service.list_pull_requests(
            db,
            current_user,
            project_id=project_id,
            state=state,
            page=page,
            page_size=page_size,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc


@router.get(
    "/{project_id}/github/pulls/{pr_number}",
    response_model=PullRequestDetailResponse,
    summary="Inspect a pull request's description and changed files read-only",
)
async def get_project_pull_request_detail(
    project_id: str,
    pr_number: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    pr_service: PullRequestIntelligenceService = Depends(get_pull_request_service),
) -> PullRequestDetailResponse:
    """Retrieve PR description and sanitized changed file diffs (never writes to GitHub)."""
    try:
        return await pr_service.get_pull_request_detail(
            db,
            current_user,
            project_id=project_id,
            pr_number=pr_number,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc


@router.post(
    "/{project_id}/github/pulls/{pr_number}/analyze",
    response_model=PullRequestAnalyzeResponse,
    summary="Compare PR changes against Hindsight engineering memories and indexed code",
)
async def analyze_project_pull_request(
    project_id: str,
    pr_number: int,
    payload: PullRequestAnalyzeRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    pr_service: PullRequestIntelligenceService = Depends(get_pull_request_service),
) -> PullRequestAnalyzeResponse:
    """Run read-only PR intelligence with Hindsight + SQLite FTS5 dual retrieval."""
    opts = payload or PullRequestAnalyzeRequest()
    try:
        return await pr_service.analyze_pull_request(
            db,
            current_user,
            project_id=project_id,
            pr_number=pr_number,
            payload=opts,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc
