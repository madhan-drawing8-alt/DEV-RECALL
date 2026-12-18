"""SQLite FTS5 source-code indexing, language-aware chunking, and search service."""

import ast
import base64
import hashlib
import logging
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import status
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.serializers import get_owned_project_or_404
from app.core.exceptions import AppError
from app.models.code_index import IndexedCodeChunk, IndexedRepositoryFile
from app.models.github import GitHubRepositoryLink
from app.models.project import Project
from app.models.user import User
from app.schemas.code_index import (
    CodeIndexStatusResponse,
    CodeIndexSyncResponse,
    CodeSearchHit,
)
from app.services.github import BINARY_EXTENSIONS, GITHUB_API_VERSION, GitHubService

logger = logging.getLogger(__name__)

MAX_INDEXABLE_FILE_BYTES = 256 * 1024  # 256 KB per source file
MAX_INDEX_FILES_PER_RUN = 350
MAX_CHUNK_LINES = 85
CHUNK_OVERLAP_LINES = 15
MAX_CHUNK_CHARS = 3200

EXCLUDED_DIRS = frozenset(
    {
        ".git",
        ".hg",
        ".svn",
        "node_modules",
        ".venv",
        "venv",
        "env",
        "__pycache__",
        ".pytest_cache",
        ".mypy_cache",
        ".ruff_cache",
        ".tox",
        "dist",
        "build",
        "out",
        ".next",
        ".nuxt",
        "coverage",
        ".nyc_output",
        "target",
        "vendor",
        ".idea",
        ".vscode",
        ".terraform",
        ".gradle",
    }
)

EXCLUDED_EXACT_FILENAMES = frozenset(
    {
        "package-lock.json",
        "yarn.lock",
        "pnpm-lock.yaml",
        "poetry.lock",
        "pipfile.lock",
        "cargo.lock",
        "go.sum",
        "composer.lock",
        "gemfile.lock",
        ".ds_store",
        "thumbs.db",
    }
)

ALLOWED_ENV_TEMPLATES = frozenset({".env.example", ".env.sample", ".env.template"})

SECRET_FILENAME_SUFFIXES = (
    ".pem",
    ".key",
    ".p12",
    ".pfx",
    ".crt",
    ".cer",
    ".jks",
    ".keystore",
)

MINIFIED_OR_GENERATED_SUFFIXES = (
    ".min.js",
    ".min.css",
    ".bundle.js",
    ".map",
)

JS_TS_SYMBOL_PATTERNS = (
    (re.compile(r"^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\b"), "function"),
    (re.compile(r"^\s*(?:export\s+(?:default\s+)?)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)\b"), "class"),
    (re.compile(r"^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)\b"), "interface"),
    (re.compile(r"^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*="), "type"),
    (re.compile(r"^\s*(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>"), "function"),
)

MARKDOWN_HEADING_RE = re.compile(r"^(#{1,3})\s+(.+?)\s*$")
QUERY_TOKEN_RE = re.compile(r"[A-Za-z0-9_]+")


@dataclass(frozen=True)
class ChunkDraft:
    """In-memory chunk emitted by language-aware splitters before persistence."""

    symbol_name: str | None
    chunk_type: str
    start_line: int
    end_line: int
    content: str


def is_excluded_index_path(file_path: str) -> bool:
    """Exclude secrets, binaries, dependencies, lockfiles, and generated artifacts."""
    clean = file_path.strip().lstrip("/")
    if not clean:
        return True

    parts = clean.split("/")
    lower_parts = [p.lower() for p in parts]
    if any(seg in EXCLUDED_DIRS for seg in lower_parts[:-1]):
        return True

    filename = parts[-1]
    lower_name = filename.lower()

    if lower_name in EXCLUDED_EXACT_FILENAMES:
        return True

    if lower_name == ".env" or (
        lower_name.startswith(".env.") and lower_name not in ALLOWED_ENV_TEMPLATES
    ):
        return True

    if lower_name.startswith(("id_rsa", "id_ed25519", "id_dsa", "id_ecdsa")):
        return True

    if any(lower_name.endswith(ext) for ext in SECRET_FILENAME_SUFFIXES):
        return True

    if lower_name.endswith(".json") and (
        "secret" in lower_name or "credential" in lower_name or "service-account" in lower_name
    ):
        return True

    if any(lower_name.endswith(ext) for ext in MINIFIED_OR_GENERATED_SUFFIXES):
        return True

    suffix = Path(lower_name).suffix
    if suffix in BINARY_EXTENSIONS:
        return True

    return False


def _slice_lines_to_windows(
    lines: list[str],
    start_line_one_based: int,
    *,
    symbol_name: str | None = None,
    chunk_type: str = "block",
    max_lines: int = MAX_CHUNK_LINES,
    overlap: int = CHUNK_OVERLAP_LINES,
) -> list[ChunkDraft]:
    if not lines:
        return []

    drafts: list[ChunkDraft] = []
    idx = 0
    total = len(lines)
    step = max(1, max_lines - overlap)

    while idx < total:
        end_idx = min(total, idx + max_lines)
        # Shrink window if text exceeds MAX_CHUNK_CHARS cleanly.
        window_lines = lines[idx:end_idx]
        text_block = "\n".join(window_lines)
        while len(text_block) > MAX_CHUNK_CHARS and len(window_lines) > 10:
            window_lines = window_lines[:-5]
            end_idx = idx + len(window_lines)
            text_block = "\n".join(window_lines)

        stripped = text_block.strip()
        if stripped:
            drafts.append(
                ChunkDraft(
                    symbol_name=symbol_name,
                    chunk_type=chunk_type,
                    start_line=start_line_one_based + idx,
                    end_line=start_line_one_based + end_idx - 1,
                    content=text_block,
                )
            )
        if end_idx >= total:
            break
        next_idx = idx + step
        if next_idx <= idx:
            next_idx = end_idx
        idx = next_idx

    return drafts


def _chunk_python_source(lines: list[str]) -> list[ChunkDraft]:
    source = "\n".join(lines)
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return _slice_lines_to_windows(lines, 1, chunk_type="module")

    nodes: list[tuple[int, int, str, str]] = []
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            end_ln = getattr(node, "end_lineno", node.lineno) or node.lineno
            start_ln = min(
                [node.lineno, *(d.lineno for d in node.decorator_list)]
            )
            nodes.append((start_ln, end_ln, node.name, "function"))
        elif isinstance(node, ast.ClassDef):
            end_ln = getattr(node, "end_lineno", node.lineno) or node.lineno
            start_ln = min(
                [node.lineno, *(d.lineno for d in node.decorator_list)]
            )
            if end_ln - start_ln + 1 <= MAX_CHUNK_LINES:
                nodes.append((start_ln, end_ln, node.name, "class"))
            else:
                # Emit class header + individual methods when class is large.
                method_nodes = [
                    child
                    for child in node.body
                    if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef))
                ]
                if method_nodes:
                    first_method_ln = min(
                        min([m.lineno, *(d.lineno for d in m.decorator_list)])
                        for m in method_nodes
                    )
                    if first_method_ln > start_ln:
                        nodes.append(
                            (start_ln, first_method_ln - 1, node.name, "class")
                        )
                    for m in method_nodes:
                        m_end = getattr(m, "end_lineno", m.lineno) or m.lineno
                        m_start = min(
                            [m.lineno, *(d.lineno for d in m.decorator_list)]
                        )
                        nodes.append(
                            (m_start, m_end, f"{node.name}.{m.name}", "method")
                        )
                else:
                    nodes.append((start_ln, end_ln, node.name, "class"))

    if not nodes:
        return _slice_lines_to_windows(lines, 1, chunk_type="module")

    nodes.sort(key=lambda item: item[0])
    drafts: list[ChunkDraft] = []

    # Capture module imports/constants header before first top-level symbol.
    first_start = nodes[0][0]
    if first_start > 1:
        header_lines = lines[: first_start - 1]
        if any(line.strip() for line in header_lines):
            drafts.extend(
                _slice_lines_to_windows(
                    header_lines,
                    1,
                    symbol_name="module_header",
                    chunk_type="module",
                )
            )

    for start_ln, end_ln, symbol, kind in nodes:
        segment = lines[start_ln - 1 : end_ln]
        drafts.extend(
            _slice_lines_to_windows(
                segment,
                start_ln,
                symbol_name=symbol,
                chunk_type=kind,
            )
        )

    return drafts or _slice_lines_to_windows(lines, 1, chunk_type="module")


def _chunk_js_ts_source(lines: list[str]) -> list[ChunkDraft]:
    markers: list[tuple[int, str, str]] = []
    for idx, line in enumerate(lines):
        # Match top-level or lightly-indented exports/declarations cleanly.
        if len(line) - len(line.lstrip()) > 2:
            continue
        for pattern, kind in JS_TS_SYMBOL_PATTERNS:
            match = pattern.match(line)
            if match:
                markers.append((idx + 1, match.group(1), kind))
                break

    if not markers:
        return _slice_lines_to_windows(lines, 1, chunk_type="module")

    drafts: list[ChunkDraft] = []
    if markers[0][0] > 1:
        header = lines[: markers[0][0] - 1]
        if any(line.strip() for line in header):
            drafts.extend(
                _slice_lines_to_windows(
                    header, 1, symbol_name="module_imports", chunk_type="module"
                )
            )

    for i, (start_ln, symbol, kind) in enumerate(markers):
        next_start = markers[i + 1][0] if i + 1 < len(markers) else len(lines) + 1
        segment = lines[start_ln - 1 : next_start - 1]
        drafts.extend(
            _slice_lines_to_windows(
                segment,
                start_ln,
                symbol_name=symbol,
                chunk_type=kind,
            )
        )

    return drafts or _slice_lines_to_windows(lines, 1, chunk_type="module")


def _chunk_markdown_source(lines: list[str]) -> list[ChunkDraft]:
    headings: list[tuple[int, str]] = []
    for idx, line in enumerate(lines):
        match = MARKDOWN_HEADING_RE.match(line)
        if match:
            headings.append((idx + 1, match.group(2).strip()[:120]))

    if not headings:
        return _slice_lines_to_windows(lines, 1, chunk_type="document")

    drafts: list[ChunkDraft] = []
    if headings[0][0] > 1:
        preamble = lines[: headings[0][0] - 1]
        if any(line.strip() for line in preamble):
            drafts.extend(
                _slice_lines_to_windows(
                    preamble, 1, symbol_name="preamble", chunk_type="section"
                )
            )

    for i, (start_ln, title) in enumerate(headings):
        next_start = headings[i + 1][0] if i + 1 < len(headings) else len(lines) + 1
        segment = lines[start_ln - 1 : next_start - 1]
        drafts.extend(
            _slice_lines_to_windows(
                segment,
                start_ln,
                symbol_name=title,
                chunk_type="section",
            )
        )
    return drafts


def chunk_source_file(source_text: str, language: str | None) -> list[ChunkDraft]:
    """Split source code into language-aware chunks with line ranges & symbol names."""
    lines = source_text.splitlines()
    if not lines or not source_text.strip():
        return []

    if language == "python":
        return _chunk_python_source(lines)
    if language in {"typescript", "tsx", "javascript", "jsx"}:
        return _chunk_js_ts_source(lines)
    if language == "markdown":
        return _chunk_markdown_source(lines)
    return _slice_lines_to_windows(lines, 1, chunk_type="block")


def delete_fts_for_chunk_ids(db: Session, chunk_ids: list[str]) -> None:
    """Remove specified chunk IDs from SQLite FTS5 index."""
    if not chunk_ids:
        return
    # Batch safely below SQLite's bind parameter limit.
    batch_size = 400
    for i in range(0, len(chunk_ids), batch_size):
        batch = chunk_ids[i : i + batch_size]
        placeholders = ", ".join(f":id_{idx}" for idx in range(len(batch)))
        params = {f"id_{idx}": val for idx, val in enumerate(batch)}
        db.execute(
            text(f"DELETE FROM code_chunks_fts WHERE chunk_id IN ({placeholders})"),
            params,
        )


def delete_fts_for_project(db: Session, project_id: str) -> None:
    """Remove all FTS5 rows belonging to a project (called on unlink/delete)."""
    db.execute(
        text("DELETE FROM code_chunks_fts WHERE project_id = :project_id"),
        {"project_id": project_id},
    )


def delete_fts_for_owner(db: Session, owner_id: str) -> None:
    """Remove all FTS5 rows belonging to a user (called on GitHub disconnect)."""
    db.execute(
        text("DELETE FROM code_chunks_fts WHERE owner_id = :owner_id"),
        {"owner_id": owner_id},
    )


def _insert_fts_rows(db: Session, chunks: list[IndexedCodeChunk]) -> None:
    for chunk in chunks:
        db.execute(
            text(
                """
                INSERT INTO code_chunks_fts (
                    chunk_id,
                    owner_id,
                    project_id,
                    file_path,
                    symbol_name,
                    language,
                    content
                ) VALUES (
                    :chunk_id,
                    :owner_id,
                    :project_id,
                    :file_path,
                    :symbol_name,
                    :language,
                    :content
                )
                """
            ),
            {
                "chunk_id": chunk.id,
                "owner_id": chunk.owner_id,
                "project_id": chunk.project_id,
                "file_path": chunk.file_path,
                "symbol_name": chunk.symbol_name or "",
                "language": chunk.language or "",
                "content": chunk.content,
            },
        )


class CodeIndexService:
    """Manages incremental GitHub repository indexing and SQLite FTS5 code search."""

    def __init__(self, github_service: GitHubService) -> None:
        self._github = github_service

    def get_index_status(
        self, db: Session, user: User, project_id: str
    ) -> CodeIndexStatusResponse:
        """Return persisted index status and counts for an owned project."""
        link = self._github._get_owned_project_link_or_error(db, user, project_id)
        return CodeIndexStatusResponse(
            project_id=link.project_id,
            repository_full_name=link.full_name,
            default_branch=link.default_branch,
            index_status=link.index_status,
            indexed_branch=link.indexed_branch,
            last_indexed_sha=link.last_indexed_sha,
            last_indexed_at=link.last_indexed_at,
            indexed_files_count=link.indexed_files_count,
            indexed_chunks_count=link.indexed_chunks_count,
            skipped_files_count=link.skipped_files_count,
            last_error=link.last_error,
        )

    def list_indexed_files(
        self,
        db: Session,
        user: User,
        project_id: str,
        *,
        page: int = 1,
        page_size: int = 50,
    ) -> tuple[list[IndexedRepositoryFile], int]:
        """List SQLite-indexed files belonging strictly to the user's project."""
        link = self._github._get_owned_project_link_or_error(db, user, project_id)
        base_filter = (
            IndexedRepositoryFile.repository_link_id == link.id,
            IndexedRepositoryFile.owner_id == user.id,
        )
        total = (
            db.scalar(
                select(func.count())
                .select_from(IndexedRepositoryFile)
                .where(*base_filter)
            )
            or 0
        )
        rows = list(
            db.scalars(
                select(IndexedRepositoryFile)
                .where(*base_filter)
                .order_by(IndexedRepositoryFile.file_path.asc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            ).all()
        )
        return rows, int(total)

    async def _fetch_branch_head_sha(
        self,
        *,
        client: httpx.AsyncClient,
        inst_token: str,
        full_name: str,
        branch: str,
    ) -> str:
        endpoint = (
            f"{self._github._settings.github_api_base_url}"
            f"/repos/{full_name}/commits/{quote(branch, safe='')}"
        )
        try:
            resp = await client.get(
                endpoint,
                headers={
                    "Authorization": f"Bearer {inst_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._github._sanitize_error(exc, inst_token)
            raise AppError(
                message=f"Failed to resolve commit SHA for '{branch}': {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        self._github._raise_for_github_api_error(
            resp,
            secret_token=inst_token,
            action_label="resolving repository head commit",
            not_found_message=f"Branch or ref '{branch}' was not found in '{full_name}'.",
        )
        data = resp.json() or {}
        sha = str(data.get("sha") or "").strip()
        if not sha:
            raise AppError(
                message="GitHub commit response lacked a commit SHA.",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        return sha

    async def _fetch_recursive_tree(
        self,
        *,
        client: httpx.AsyncClient,
        inst_token: str,
        full_name: str,
        tree_ref: str,
    ) -> tuple[list[dict[str, Any]], bool]:
        endpoint = (
            f"{self._github._settings.github_api_base_url}"
            f"/repos/{full_name}/git/trees/{quote(tree_ref, safe='')}?recursive=1"
        )
        try:
            resp = await client.get(
                endpoint,
                headers={
                    "Authorization": f"Bearer {inst_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._github._sanitize_error(exc, inst_token)
            raise AppError(
                message=f"Failed to fetch repository git tree: {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        self._github._raise_for_github_api_error(
            resp,
            secret_token=inst_token,
            action_label="fetching repository tree for indexing",
            not_found_message=f"Git tree for ref '{tree_ref}' was not found.",
        )
        body = resp.json() or {}
        return list(body.get("tree") or []), bool(body.get("truncated", False))

    async def _fetch_blob_text(
        self,
        *,
        client: httpx.AsyncClient,
        inst_token: str,
        full_name: str,
        blob_sha: str,
    ) -> str | None:
        endpoint = (
            f"{self._github._settings.github_api_base_url}"
            f"/repos/{full_name}/git/blobs/{quote(blob_sha, safe='')}"
        )
        try:
            resp = await client.get(
                endpoint,
                headers={
                    "Authorization": f"Bearer {inst_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": GITHUB_API_VERSION,
                },
            )
        except httpx.HTTPError as exc:
            err = self._github._sanitize_error(exc, inst_token)
            raise AppError(
                message=f"Failed to download blob '{blob_sha[:7]}': {err}",
                code="github_upstream_error",
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from exc

        self._github._raise_for_github_api_error(
            resp,
            secret_token=inst_token,
            action_label="fetching source blob",
        )
        body = resp.json() or {}
        if body.get("encoding") != "base64" or not body.get("content"):
            return None

        try:
            raw_bytes = base64.b64decode(body["content"], validate=False)
        except Exception:
            return None

        if len(raw_bytes) > MAX_INDEXABLE_FILE_BYTES or b"\x00" in raw_bytes:
            return None
        try:
            return raw_bytes.decode("utf-8")
        except UnicodeDecodeError:
            return None

    async def sync_project_repository(
        self,
        db: Session,
        user: User,
        *,
        project_id: str,
        full_reindex: bool = False,
        ref: str | None = None,
    ) -> CodeIndexSyncResponse:
        """Incrementally or fully index a linked read-only repository into SQLite FTS5."""
        self._github._require_configured()
        link = self._github._get_owned_project_link_or_error(db, user, project_id)
        resolved_branch = self._github._sanitize_git_ref(ref, link.default_branch)

        link.index_status = "indexing"
        link.last_error = None
        db.add(link)
        db.commit()

        files_scanned = 0
        files_indexed = 0
        files_unchanged = 0
        files_skipped = 0
        files_deleted = 0
        chunks_created = 0
        truncated = False
        commit_sha: str | None = None
        fatal_error: str | None = None
        inst_token = ""

        try:
            inst_token, _ = await self._github.create_ephemeral_installation_token(
                db, user, link.installation_id
            )
            client = await self._github._get_client()

            commit_sha = await self._fetch_branch_head_sha(
                client=client,
                inst_token=inst_token,
                full_name=link.full_name,
                branch=resolved_branch,
            )
            tree_items, tree_truncated = await self._fetch_recursive_tree(
                client=client,
                inst_token=inst_token,
                full_name=link.full_name,
                tree_ref=commit_sha,
            )
            if tree_truncated:
                truncated = True

            if full_reindex:
                delete_fts_for_project(db, link.project_id)
                db.query(IndexedRepositoryFile).filter(
                    IndexedRepositoryFile.repository_link_id == link.id
                ).delete(synchronize_session=False)
                db.commit()

            existing_files = {
                row.file_path: row
                for row in db.scalars(
                    select(IndexedRepositoryFile).where(
                        IndexedRepositoryFile.repository_link_id == link.id
                    )
                ).all()
            }

            blob_candidates: list[tuple[str, str, int]] = []
            active_paths: set[str] = set()
            for entry in tree_items:
                if entry.get("type") != "blob":
                    continue
                path = str(entry.get("path") or "").strip()
                blob_sha = str(entry.get("sha") or "").strip()
                size_bytes = int(entry.get("size") or 0)
                if not path or not blob_sha:
                    continue
                files_scanned += 1
                if is_excluded_index_path(path) or size_bytes > MAX_INDEXABLE_FILE_BYTES or size_bytes == 0:
                    files_skipped += 1
                    continue
                active_paths.add(path)
                blob_candidates.append((path, blob_sha, size_bytes))

            # Remove files deleted from the repository or newly excluded.
            stale_paths = [p for p in existing_files if p not in active_paths]
            for stale_path in stale_paths:
                stale_row = existing_files.pop(stale_path)
                stale_chunk_ids = list(
                    db.scalars(
                        select(IndexedCodeChunk.id).where(
                            IndexedCodeChunk.indexed_file_id == stale_row.id
                        )
                    ).all()
                )
                delete_fts_for_chunk_ids(db, stale_chunk_ids)
                db.delete(stale_row)
                files_deleted += 1
            if stale_paths:
                db.commit()

            if len(blob_candidates) > MAX_INDEX_FILES_PER_RUN:
                truncated = True
                blob_candidates = blob_candidates[:MAX_INDEX_FILES_PER_RUN]

            for file_path, blob_sha, size_bytes in blob_candidates:
                existing = existing_files.get(file_path)
                if (
                    not full_reindex
                    and existing is not None
                    and existing.blob_sha == blob_sha
                    and existing.branch == resolved_branch
                ):
                    files_unchanged += 1
                    continue

                source_text = await self._fetch_blob_text(
                    client=client,
                    inst_token=inst_token,
                    full_name=link.full_name,
                    blob_sha=blob_sha,
                )
                if source_text is None:
                    files_skipped += 1
                    continue

                language = self._github._detect_language(file_path)
                drafts = chunk_source_file(source_text, language)
                if not drafts:
                    files_skipped += 1
                    continue

                if existing is not None:
                    old_chunk_ids = list(
                        db.scalars(
                            select(IndexedCodeChunk.id).where(
                                IndexedCodeChunk.indexed_file_id == existing.id
                            )
                        ).all()
                    )
                    delete_fts_for_chunk_ids(db, old_chunk_ids)
                    db.query(IndexedCodeChunk).filter(
                        IndexedCodeChunk.indexed_file_id == existing.id
                    ).delete(synchronize_session=False)
                    file_record = existing
                else:
                    file_record = IndexedRepositoryFile(
                        repository_link_id=link.id,
                        project_id=link.project_id,
                        owner_id=user.id,
                        file_path=file_path,
                        blob_sha=blob_sha,
                        branch=resolved_branch,
                    )

                file_record.blob_sha = blob_sha
                file_record.branch = resolved_branch
                file_record.commit_sha = commit_sha
                file_record.language = language
                file_record.size_bytes = size_bytes
                file_record.line_count = len(source_text.splitlines())
                file_record.chunk_count = len(drafts)
                db.add(file_record)
                db.flush()

                new_chunks: list[IndexedCodeChunk] = []
                for idx, draft in enumerate(drafts):
                    content_hash = hashlib.sha256(
                        draft.content.encode("utf-8")
                    ).hexdigest()
                    chunk_row = IndexedCodeChunk(
                        indexed_file_id=file_record.id,
                        repository_link_id=link.id,
                        project_id=link.project_id,
                        owner_id=user.id,
                        repository_full_name=link.full_name,
                        branch=resolved_branch,
                        commit_sha=commit_sha,
                        file_path=file_path,
                        chunk_index=idx,
                        symbol_name=draft.symbol_name,
                        chunk_type=draft.chunk_type,
                        language=language,
                        start_line=draft.start_line,
                        end_line=draft.end_line,
                        content=draft.content,
                        content_hash=content_hash,
                    )
                    db.add(chunk_row)
                    new_chunks.append(chunk_row)

                db.flush()
                _insert_fts_rows(db, new_chunks)
                db.commit()

                files_indexed += 1
                chunks_created += len(new_chunks)

        except AppError as exc:
            fatal_error = self._github._sanitize_error(exc.message, inst_token)
            if exc.code in {"github_token_unauthorized", "github_token_corrupted", "github_rate_limited"}:
                # Persist partial counts + error state before surfacing status/error cleanly.
                total_files = (
                    db.scalar(
                        select(func.count())
                        .select_from(IndexedRepositoryFile)
                        .where(IndexedRepositoryFile.repository_link_id == link.id)
                    )
                    or 0
                )
                total_chunks = (
                    db.scalar(
                        select(func.count())
                        .select_from(IndexedCodeChunk)
                        .where(IndexedCodeChunk.repository_link_id == link.id)
                    )
                    or 0
                )
                link.index_status = "partial_error" if total_files > 0 else "failed"
                link.indexed_branch = resolved_branch
                if commit_sha:
                    link.last_indexed_sha = commit_sha
                link.indexed_files_count = int(total_files)
                link.indexed_chunks_count = int(total_chunks)
                link.skipped_files_count = files_skipped
                link.last_error = fatal_error
                db.add(link)
                db.commit()
                raise
        except Exception as exc:
            fatal_error = self._github._sanitize_error(str(exc), inst_token)

        total_files = (
            db.scalar(
                select(func.count())
                .select_from(IndexedRepositoryFile)
                .where(IndexedRepositoryFile.repository_link_id == link.id)
            )
            or 0
        )
        total_chunks = (
            db.scalar(
                select(func.count())
                .select_from(IndexedCodeChunk)
                .where(IndexedCodeChunk.repository_link_id == link.id)
            )
            or 0
        )

        if fatal_error:
            final_status = "partial_error" if total_files > 0 else "failed"
        else:
            final_status = "indexed"
            link.last_indexed_at = datetime.now(timezone.utc)

        link.index_status = final_status
        link.indexed_branch = resolved_branch
        if commit_sha:
            link.last_indexed_sha = commit_sha
        link.indexed_files_count = int(total_files)
        link.indexed_chunks_count = int(total_chunks)
        link.skipped_files_count = files_skipped
        link.last_error = fatal_error
        db.add(link)
        db.commit()

        return CodeIndexSyncResponse(
            project_id=link.project_id,
            repository_full_name=link.full_name,
            branch=resolved_branch,
            commit_sha=commit_sha,
            full_reindex=full_reindex,
            status=final_status,
            files_scanned=files_scanned,
            files_indexed=files_indexed,
            files_unchanged=files_unchanged,
            files_skipped=files_skipped,
            files_deleted=files_deleted,
            chunks_created=chunks_created,
            total_indexed_files=int(total_files),
            total_indexed_chunks=int(total_chunks),
            truncated=truncated,
            last_error=fatal_error,
        )

    def search_code(
        self,
        db: Session,
        user: User,
        *,
        query: str,
        project_id: str | None = None,
        language: str | None = None,
        limit: int = 20,
    ) -> list[CodeSearchHit]:
        """Search user-owned indexed code chunks using SQLite FTS5 BM25 ranking."""
        if project_id is not None:
            get_owned_project_or_404(db, project_id, user.id)

        tokens = QUERY_TOKEN_RE.findall(query)
        # Deduplicate while preserving order.
        seen_tok: set[str] = set()
        unique_tokens: list[str] = []
        for tok in tokens:
            low = tok.lower()
            if low not in seen_tok:
                seen_tok.add(low)
                unique_tokens.append(tok)

        if not unique_tokens:
            return []

        and_expr = " AND ".join(f'"{t}"*' for t in unique_tokens[:8])
        or_expr = " OR ".join(f'"{t}"*' for t in unique_tokens[:8])

        def _run_fts(match_expr: str) -> list[Any]:
            filters = [
                "code_chunks_fts MATCH :match_expr",
                "code_chunks_fts.owner_id = :owner_id",
            ]
            params: dict[str, Any] = {
                "match_expr": match_expr,
                "owner_id": user.id,
                "limit": limit,
            }
            if project_id:
                filters.append("code_chunks_fts.project_id = :project_id")
                params["project_id"] = project_id
            if language and language.strip():
                filters.append("LOWER(c.language) = :language")
                params["language"] = language.strip().lower()

            where_sql = " AND ".join(filters)
            sql = text(
                f"""
                SELECT
                    c.id,
                    c.project_id,
                    p.name AS project_name,
                    c.repository_full_name,
                    c.branch,
                    c.commit_sha,
                    c.file_path,
                    c.symbol_name,
                    c.chunk_type,
                    c.language,
                    c.start_line,
                    c.end_line,
                    c.content,
                    bm25(code_chunks_fts, 3.0, 4.0, 1.5, 1.0) AS rank_score
                FROM code_chunks_fts
                JOIN indexed_code_chunks c ON c.id = code_chunks_fts.chunk_id
                JOIN projects p ON p.id = c.project_id
                WHERE {where_sql}
                  AND c.owner_id = :owner_id
                  AND p.owner_id = :owner_id
                ORDER BY rank_score ASC
                LIMIT :limit
                """
            )
            return list(db.execute(sql, params).fetchall())

        rows = _run_fts(and_expr)
        if not rows and len(unique_tokens) > 1:
            rows = _run_fts(or_expr)

        hits: list[CodeSearchHit] = []
        for row in rows:
            # SQLite bm25 returns negative numbers where more negative = better match.
            raw_bm25 = float(row.rank_score) if row.rank_score is not None else 0.0
            normalized_score = round(abs(raw_bm25), 4)
            hits.append(
                CodeSearchHit(
                    chunk_id=row.id,
                    project_id=row.project_id,
                    project_name=row.project_name,
                    repository_full_name=row.repository_full_name,
                    branch=row.branch,
                    commit_sha=row.commit_sha,
                    file_path=row.file_path,
                    symbol_name=row.symbol_name,
                    chunk_type=row.chunk_type,
                    language=row.language,
                    start_line=row.start_line,
                    end_line=row.end_line,
                    content=row.content,
                    score=normalized_score,
                )
            )
        return hits
