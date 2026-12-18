"""FastAPI routes for Milestone 4 read-only code indexing and SQLite FTS5 code search."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_code_index_service
from app.api.routes.github import _translate_upstream_token_error
from app.core.exceptions import AppError
from app.core.security import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.code_index import (
    CodeIndexStatusResponse,
    CodeIndexSyncRequest,
    CodeIndexSyncResponse,
    CodeSearchResponse,
    IndexedFileItem,
    IndexedFilesResponse,
)
from app.services.code_index import CodeIndexService

project_code_index_router = APIRouter(prefix="/projects", tags=["code-index"])
code_search_router = APIRouter(prefix="/code-search", tags=["code-index"])


@project_code_index_router.get(
    "/{project_id}/code-index/status",
    response_model=CodeIndexStatusResponse,
    summary="Get code index status and statistics for an owned project",
)
def get_project_code_index_status(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    code_index_service: CodeIndexService = Depends(get_code_index_service),
) -> CodeIndexStatusResponse:
    """Return persisted SQLite code indexing counts and status."""
    return code_index_service.get_index_status(db, current_user, project_id)


@project_code_index_router.post(
    "/{project_id}/code-index/sync",
    response_model=CodeIndexSyncResponse,
    summary="Run incremental or full read-only code indexing for a linked project",
)
async def sync_project_code_index(
    project_id: str,
    payload: CodeIndexSyncRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    code_index_service: CodeIndexService = Depends(get_code_index_service),
) -> CodeIndexSyncResponse:
    """Fetch changed source files read-only via GitHub App and update SQLite FTS5."""
    opts = payload or CodeIndexSyncRequest()
    try:
        return await code_index_service.sync_project_repository(
            db,
            current_user,
            project_id=project_id,
            full_reindex=opts.full_reindex,
            ref=opts.ref,
        )
    except AppError as exc:
        raise _translate_upstream_token_error(exc) from exc


@project_code_index_router.get(
    "/{project_id}/code-index/files",
    response_model=IndexedFilesResponse,
    summary="List indexed source files for an owned project",
)
def list_project_indexed_files(
    project_id: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    code_index_service: CodeIndexService = Depends(get_code_index_service),
) -> IndexedFilesResponse:
    """Return paginated metadata for files indexed in SQLite."""
    rows, total = code_index_service.list_indexed_files(
        db,
        current_user,
        project_id,
        page=page,
        page_size=page_size,
    )
    items = [
        IndexedFileItem(
            id=row.id,
            file_path=row.file_path,
            blob_sha=row.blob_sha,
            branch=row.branch,
            commit_sha=row.commit_sha,
            language=row.language,
            size_bytes=row.size_bytes,
            line_count=row.line_count,
            chunk_count=row.chunk_count,
            updated_at=row.updated_at,
        )
        for row in rows
    ]
    return IndexedFilesResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


@code_search_router.get(
    "",
    response_model=CodeSearchResponse,
    summary="Full-text search indexed repository source code using SQLite FTS5",
)
def search_indexed_code(
    q: str = Query(..., min_length=1, max_length=200),
    project_id: str | None = Query(default=None),
    language: str | None = Query(default=None, max_length=48),
    limit: int = Query(default=20, ge=1, le=50),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    code_index_service: CodeIndexService = Depends(get_code_index_service),
) -> CodeSearchResponse:
    """Search user-owned indexed source code chunks via SQLite FTS5 BM25 ranking."""
    hits = code_index_service.search_code(
        db,
        current_user,
        query=q,
        project_id=project_id,
        language=language,
        limit=limit,
    )
    return CodeSearchResponse(
        query=q,
        total=len(hits),
        items=hits,
    )
