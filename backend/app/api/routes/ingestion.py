"""Authenticated project-owner-scoped routes for Phase 6 (2K.3A) ingestion candidates."""

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_ingestion_service
from app.api.routes.github import _translate_upstream_token_error
from app.core.exceptions import AppError
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.ingestion import (
    IngestionApproveRequest,
    IngestionApproveResponse,
    IngestionCandidateCreate,
    IngestionCandidateResponse,
    IngestionCandidateStatus,
    IngestionCandidateUpdate,
    IngestionRejectRequest,
    PaginatedIngestionCandidatesResponse,
)
from app.services.ingestion import IngestionService

project_ingestion_router = APIRouter(prefix="/projects", tags=["ingestion"])
candidate_ingestion_router = APIRouter(prefix="/ingestion-candidates", tags=["ingestion"])


@project_ingestion_router.post(
    "/{project_id}/ingestion-candidates",
    response_model=IngestionCandidateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Submit engineering notes, agent capture, or an accessible GitHub PR as a candidate",
)
async def create_ingestion_candidate(
    project_id: str,
    payload: IngestionCandidateCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ingestion_service: IngestionService = Depends(get_ingestion_service),
) -> IngestionCandidateResponse:
    """Create a pending review candidate (never directly mutates EngineeringExperience)."""
    try:
        return await ingestion_service.create_candidate(
            db,
            current_user,
            project_id=project_id,
            payload=payload,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc


@project_ingestion_router.post(
    "/{project_id}/ingestion-candidates/upload",
    response_model=IngestionCandidateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Upload a Markdown, TXT, or PDF document as a pending ingestion candidate",
)
async def upload_document_ingestion_candidate(
    project_id: str,
    file: UploadFile = File(...),
    normalize_with_ai: bool = Form(default=False),
    title: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ingestion_service: IngestionService = Depends(get_ingestion_service),
) -> IngestionCandidateResponse:
    """Validate, extract, sanitize, and stage an uploaded document without creating permanent memories."""
    try:
        return await ingestion_service.create_candidate_from_document(
            db,
            current_user,
            project_id=project_id,
            upload_file=file,
            normalize_with_ai=normalize_with_ai,
            title_hint=title,
        )
    finally:
        await file.close()


@project_ingestion_router.get(
    "/{project_id}/ingestion-candidates",
    response_model=PaginatedIngestionCandidatesResponse,
    summary="List ingestion candidates for an owned project",
)
def list_ingestion_candidates(
    project_id: str,
    status_filter: IngestionCandidateStatus | None = Query(default=None, alias="status"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ingestion_service: IngestionService = Depends(get_ingestion_service),
) -> PaginatedIngestionCandidatesResponse:
    """List paginated ingestion candidates filtered optionally by status."""
    return ingestion_service.list_candidates(
        db,
        current_user,
        project_id=project_id,
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )


@candidate_ingestion_router.get(
    "/{candidate_id}",
    response_model=IngestionCandidateResponse,
    summary="Retrieve details of an owned ingestion candidate",
)
def get_ingestion_candidate(
    candidate_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ingestion_service: IngestionService = Depends(get_ingestion_service),
) -> IngestionCandidateResponse:
    """Return full candidate draft, sanitized source, and provenance."""
    return ingestion_service.get_candidate(
        db, current_user, candidate_id=candidate_id
    )


@candidate_ingestion_router.patch(
    "/{candidate_id}",
    response_model=IngestionCandidateResponse,
    summary="Edit normalized draft fields on a pending ingestion candidate",
)
def update_ingestion_candidate(
    candidate_id: str,
    payload: IngestionCandidateUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ingestion_service: IngestionService = Depends(get_ingestion_service),
) -> IngestionCandidateResponse:
    """Update draft fields before explicit developer approval or rejection."""
    return ingestion_service.update_candidate(
        db, current_user, candidate_id=candidate_id, payload=payload
    )


@candidate_ingestion_router.post(
    "/{candidate_id}/approve",
    response_model=IngestionApproveResponse,
    summary="Approve an ingestion candidate and enqueue Hindsight outbox synchronization",
)
async def approve_ingestion_candidate(
    candidate_id: str,
    payload: IngestionApproveRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ingestion_service: IngestionService = Depends(get_ingestion_service),
) -> IngestionApproveResponse:
    """Promote an approved candidate into an EngineeringExperience cleanly and idempotently."""
    return await ingestion_service.approve_candidate(
        db, current_user, candidate_id=candidate_id, payload=payload
    )


@candidate_ingestion_router.post(
    "/{candidate_id}/reject",
    response_model=IngestionCandidateResponse,
    summary="Reject an ingestion candidate with an optional review reason",
)
def reject_ingestion_candidate(
    candidate_id: str,
    payload: IngestionRejectRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    ingestion_service: IngestionService = Depends(get_ingestion_service),
) -> IngestionCandidateResponse:
    """Mark a pending or failed candidate rejected without creating a memory."""
    return ingestion_service.reject_candidate(
        db, current_user, candidate_id=candidate_id, payload=payload
    )
