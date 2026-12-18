"""Pydantic schemas for Milestone 4 SQLite code indexing and FTS5 code search."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class CodeIndexSyncRequest(BaseModel):
    """Options to trigger incremental or full read-only repository indexing."""

    full_reindex: bool = False
    ref: str | None = Field(default=None, max_length=200)


class CodeIndexStatusResponse(BaseModel):
    """Current indexing metadata and counts for an owned project's linked repository."""

    project_id: str
    repository_full_name: str
    default_branch: str | None = None
    index_status: Literal[
        "never_indexed", "indexing", "indexed", "partial_error", "failed"
    ] | str
    indexed_branch: str | None = None
    last_indexed_sha: str | None = None
    last_indexed_at: datetime | None = None
    indexed_files_count: int = 0
    indexed_chunks_count: int = 0
    skipped_files_count: int = 0
    last_error: str | None = None


class CodeIndexSyncResponse(BaseModel):
    """Detailed outcome report after a repository indexing run."""

    project_id: str
    repository_full_name: str
    branch: str
    commit_sha: str | None = None
    full_reindex: bool = False
    status: str
    files_scanned: int = 0
    files_indexed: int = 0
    files_unchanged: int = 0
    files_skipped: int = 0
    files_deleted: int = 0
    chunks_created: int = 0
    total_indexed_files: int = 0
    total_indexed_chunks: int = 0
    truncated: bool = False
    last_error: str | None = None


class IndexedFileItem(BaseModel):
    """Metadata for a single indexed repository file in SQLite."""

    id: str
    file_path: str
    blob_sha: str
    branch: str
    commit_sha: str | None = None
    language: str | None = None
    size_bytes: int
    line_count: int
    chunk_count: int
    updated_at: datetime


class IndexedFilesResponse(BaseModel):
    """Paginated list of indexed files for a project."""

    items: list[IndexedFileItem] = Field(default_factory=list)
    total: int
    page: int = 1
    page_size: int = 50


class CodeSearchHit(BaseModel):
    """Ranked FTS5 source-code chunk matched against the user's indexed repositories."""

    chunk_id: str
    project_id: str
    project_name: str
    repository_full_name: str
    branch: str
    commit_sha: str | None = None
    file_path: str
    symbol_name: str | None = None
    chunk_type: str
    language: str | None = None
    start_line: int
    end_line: int
    content: str
    score: float


class CodeSearchResponse(BaseModel):
    """Search response from the SQLite FTS5 code index."""

    query: str
    total: int
    items: list[CodeSearchHit] = Field(default_factory=list)
