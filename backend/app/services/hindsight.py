"""Async Hindsight Cloud integration service built on hindsight-client 1.3.2."""

import asyncio
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Literal, Protocol

from hindsight_client import Hindsight

from app.core.config import Settings, get_settings
from app.models.experience import EngineeringExperience
from app.models.project import Project

logger = logging.getLogger(__name__)

DOCUMENT_ID_PREFIX = "exp-"
BEARER_TOKEN_PATTERN = re.compile(r"Bearer\s+[A-Za-z0-9._\-]+", re.IGNORECASE)


class HindsightClientProtocol(Protocol):
    """Minimal structural protocol matching hindsight_client.Hindsight async APIs."""

    documents: Any
    monitoring: Any

    async def acreate_bank(self, **kwargs: Any) -> Any: ...
    async def adelete_bank(self, bank_id: str) -> Any: ...
    async def aretain(self, **kwargs: Any) -> Any: ...
    async def arecall(self, **kwargs: Any) -> Any: ...
    async def aget_version(self) -> Any: ...
    async def aclose(self) -> Any: ...


@dataclass(frozen=True)
class HindsightHealthResult:
    """Non-mutating Hindsight connectivity and readiness summary."""

    enabled: bool
    status: Literal["disabled", "connected", "degraded", "unreachable"]
    api_version: str | None = None
    database: str | None = None
    error: str | None = None


@dataclass(frozen=True)
class SyncOperationResult:
    """Outcome of a Hindsight bank or document mutation."""

    success: bool
    bank_id: str
    document_id: str | None = None
    synced_at: datetime | None = None
    error: str | None = None
    disabled: bool = False
    error_category: str | None = None
    retryable: bool = True
    already_missing: bool = False


@dataclass(frozen=True)
class RecalledMemoryItem:
    """Normalized recalled item extracted from a Hindsight RecallResponse."""

    memory_id: str
    bank_id: str
    document_id: str | None
    experience_id: str | None
    text: str
    fact_type: str | None = None
    context: str | None = None
    tags: list[str] = field(default_factory=list)
    metadata: dict[str, str] = field(default_factory=dict)
    score: float | None = None


@dataclass(frozen=True)
class RecallSearchResult:
    """Outcome of querying Hindsight memory banks with user/project isolation."""

    success: bool
    items: list[RecalledMemoryItem] = field(default_factory=list)
    error: str | None = None
    disabled: bool = False


def build_project_bank_id(owner_id: str, project_id: str) -> str:
    """Return a deterministic, owner- and project-scoped Hindsight bank ID."""
    clean_owner = owner_id.strip()
    clean_project = project_id.strip()
    if not clean_owner or not clean_project:
        raise ValueError("Both owner_id and project_id are required for bank isolation.")
    return f"devrecall-u-{clean_owner}-p-{clean_project}"


def build_demo_project_bank_id(
    owner_id: str,
    project_id: str,
    *,
    prefix: str = "devrecall-demo",
) -> str:
    """Return an isolated demo Hindsight bank ID that never collides with real banks."""
    clean_prefix = (prefix or "devrecall-demo").strip().lower().strip("-")
    if not clean_prefix or clean_prefix == "devrecall" or "demo" not in clean_prefix:
        clean_prefix = "devrecall-demo"
    clean_owner = owner_id.strip()
    clean_project = project_id.strip()
    if not clean_owner or not clean_project:
        raise ValueError("Both owner_id and project_id are required for demo bank isolation.")
    return f"{clean_prefix}-u-{clean_owner}-p-{clean_project}"


def is_demo_bank_id(bank_id: str | None) -> bool:
    """Return True only when bank_id follows the isolated demo bank prefix convention."""
    if not bank_id:
        return False
    return "-u-" in bank_id and "-p-" in bank_id and "demo" in bank_id.split("-u-", 1)[0]


def build_experience_document_id(experience_id: str) -> str:
    """Return a deterministic Hindsight document ID for an engineering experience."""
    clean_id = experience_id.strip()
    if not clean_id:
        raise ValueError("experience_id is required to build a Hindsight document ID.")
    return f"{DOCUMENT_ID_PREFIX}{clean_id}"


def extract_experience_id(document_id: str | None) -> str | None:
    """Extract the DEVRECALL experience ID from a deterministic document ID."""
    if not document_id:
        return None
    if document_id.startswith(DOCUMENT_ID_PREFIX):
        extracted = document_id[len(DOCUMENT_ID_PREFIX) :].strip()
        return extracted or None
    return document_id.strip() or None


def resolve_project_bank_id(project: Project, owner_id: str) -> str:
    """Resolve and validate the project's Hindsight bank ID for the given owner."""
    if project.owner_id != owner_id:
        raise PermissionError("Cannot resolve Hindsight bank for an unowned project.")
    demo_prefix = get_settings().demo_bank_prefix
    demo_expected = build_demo_project_bank_id(owner_id, project.id, prefix=demo_prefix)
    if project.hindsight_bank_id and project.hindsight_bank_id == demo_expected:
        return project.hindsight_bank_id
    if is_demo_bank_id(project.hindsight_bank_id) and project.hindsight_bank_id.endswith(
        f"-u-{owner_id}-p-{project.id}"
    ):
        return project.hindsight_bank_id
    expected = build_project_bank_id(owner_id, project.id)
    if project.hindsight_bank_id and project.hindsight_bank_id == expected:
        return project.hindsight_bank_id
    return expected


def format_experience_content(
    experience: EngineeringExperience,
    project: Project,
) -> str:
    """Render an EngineeringExperience into structured text for Hindsight retention."""
    lines = [
        f"Project: {project.name}",
        f"Title: {experience.title}",
        f"Experience Type: {experience.category}",
        f"Verification Status: {experience.verification_status}",
    ]
    technologies = [str(t).strip() for t in (experience.tags or []) if str(t).strip()]
    if technologies:
        lines.append(f"Technologies: {', '.join(technologies)}")

    lines.extend(["", "Description:", experience.summary.strip()])

    if experience.problem_context and experience.problem_context.strip():
        lines.extend(["", "Problem / Context:", experience.problem_context.strip()])

    if (
        experience.implementation_details
        and experience.implementation_details.strip()
    ):
        lines.extend(
            [
                "",
                "Approach / Implementation Details:",
                experience.implementation_details.strip(),
            ]
        )

    if experience.resolution and experience.resolution.strip():
        lines.extend(["", "Outcome / Verification Notes:", experience.resolution.strip()])

    if experience.source_ref and experience.source_ref.strip():
        lines.extend(["", f"Source Reference: {experience.source_ref.strip()}"])

    return "\n".join(lines)


def build_experience_metadata(
    experience: EngineeringExperience,
    project: Project,
    owner_id: str,
) -> dict[str, str]:
    """Build string-only static metadata attached to a retained Hindsight document."""
    metadata: dict[str, str] = {
        "experience_id": experience.id,
        "project_id": project.id,
        "project_name": project.name,
        "owner_id": owner_id,
        "experience_type": experience.category,
        "verification_status": experience.verification_status,
    }
    if experience.source_ref:
        metadata["source_ref"] = experience.source_ref
    return metadata


def build_experience_tags(
    experience: EngineeringExperience,
    project: Project,
    owner_id: str,
) -> list[str]:
    """Build deterministic isolation and filter tags for Hindsight retain/recall."""
    tags = [
        f"user:{owner_id}",
        f"project:{project.id}",
        f"type:{experience.category}",
        f"status:{experience.verification_status}",
    ]
    for tech in experience.tags or []:
        cleaned = str(tech).strip().lower()
        if cleaned:
            tags.append(f"tech:{cleaned}")
    return tags


def apply_sync_result(
    experience: EngineeringExperience,
    project: Project,
    result: SyncOperationResult,
) -> None:
    """Persist Hindsight sync status/error fields onto ORM models without hiding failures."""
    if result.disabled:
        if experience.hindsight_sync_status != "synced":
            experience.hindsight_sync_status = "pending"
        return

    if result.success:
        project.hindsight_bank_id = result.bank_id
        experience.hindsight_memory_id = result.document_id
        experience.hindsight_synced_at = result.synced_at or datetime.now(timezone.utc)
        experience.hindsight_sync_status = "synced"
        experience.hindsight_sync_error = None
    else:
        experience.hindsight_sync_status = "failed"
        experience.hindsight_sync_error = result.error or "Hindsight sync failed."


def _classify_exception(
    exc: Exception,
    *,
    for_delete: bool = False,
) -> tuple[str, bool, bool]:
    """Classify a Hindsight exception as (category, retryable, already_missing)."""
    status_code = getattr(exc, "status", None)
    if status_code is None:
        resp = getattr(exc, "response", None)
        status_code = getattr(resp, "status_code", None)

    if isinstance(status_code, int):
        if for_delete and status_code == 404:
            return "already_missing", False, True
        if status_code == 429:
            return "rate_limited", True, False
        if status_code in {408, 425} or status_code >= 500:
            return "server_error", True, False
        if 400 <= status_code < 500:
            return "permanent_client_error", False, False

    if isinstance(exc, (TimeoutError, asyncio.TimeoutError, ConnectionError, OSError)):
        return "transient_network", True, False

    type_name = type(exc).__name__.lower()
    if "timeout" in type_name or "connect" in type_name or "network" in type_name:
        return "transient_network", True, False

    return "unexpected_error", True, False


def _sanitize_error(exc: Exception, api_key: str | None) -> str:
    """Format an exception summary while stripping any credentials or Bearer tokens."""
    status_code = getattr(exc, "status", None)
    reason = getattr(exc, "reason", None)
    if status_code is not None:
        detail = f"HTTP {status_code}"
        if reason:
            detail = f"{detail} ({reason})"
        return detail

    raw = str(exc).strip() or type(exc).__name__
    if api_key:
        raw = raw.replace(api_key, "[REDACTED]")
    raw = BEARER_TOKEN_PATTERN.sub("Bearer [REDACTED]", raw)
    return f"{type(exc).__name__}: {raw[:240]}"


def _extract_score(item: Any) -> float | None:
    scores = getattr(item, "scores", None)
    if scores is None:
        return None
    for attr in ("combined", "rerank", "semantic", "score"):
        val = getattr(scores, attr, None)
        if isinstance(val, (int, float)):
            return float(val)
    return None


class HindsightService:
    """Manages Hindsight client lifecycle and isolated memory operations."""

    def __init__(
        self,
        settings: Settings | None = None,
        client_factory: Callable[[Settings], HindsightClientProtocol] | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._client_factory = client_factory
        self._client: HindsightClientProtocol | None = None
        self._lock = asyncio.Lock()

    @property
    def is_enabled(self) -> bool:
        """Return True when Hindsight integration is enabled in settings."""
        return self._settings.hindsight_enabled

    def _secret_api_key(self) -> str | None:
        secret = self._settings.hindsight_api_key
        if secret is None:
            return None
        value = secret.get_secret_value().strip()
        return value or None

    async def _get_client(self) -> HindsightClientProtocol:
        if self._client is not None:
            return self._client

        async with self._lock:
            if self._client is None:
                if self._client_factory is not None:
                    self._client = self._client_factory(self._settings)
                else:
                    self._client = Hindsight(
                        base_url=self._settings.hindsight_base_url,
                        api_key=self._secret_api_key(),
                        timeout=self._settings.hindsight_timeout_seconds,
                        user_agent=f"devrecall-backend/{self._settings.app_version}",
                    )
        return self._client

    async def aclose(self) -> None:
        """Close the underlying async Hindsight HTTP client cleanly."""
        async with self._lock:
            client = self._client
            self._client = None

        if client is not None:
            try:
                await client.aclose()
            except Exception as exc:
                logger.warning(
                    "Error while closing Hindsight client: %s",
                    _sanitize_error(exc, self._secret_api_key()),
                )

    async def check_health(self) -> HindsightHealthResult:
        """Run non-mutating version and readiness checks against Hindsight."""
        if not self.is_enabled:
            return HindsightHealthResult(enabled=False, status="disabled")

        api_key = self._secret_api_key()
        try:
            client = await self._get_client()
            version_resp = await client.aget_version()
            readiness_resp = await client.monitoring.get_readiness()

            readiness_status = (
                readiness_resp.get("status")
                if isinstance(readiness_resp, dict)
                else getattr(readiness_resp, "status", None)
            )
            db_status = (
                readiness_resp.get("database")
                if isinstance(readiness_resp, dict)
                else getattr(readiness_resp, "database", None)
            )
            is_healthy = readiness_status in (None, "healthy", "ok")
            return HindsightHealthResult(
                enabled=True,
                status="connected" if is_healthy else "degraded",
                api_version=getattr(version_resp, "api_version", None),
                database=db_status,
            )
        except Exception as exc:
            error_msg = _sanitize_error(exc, api_key)
            logger.warning("Hindsight health check failed: %s", error_msg)
            return HindsightHealthResult(
                enabled=True,
                status="unreachable",
                error=error_msg,
            )

    async def ensure_project_bank(
        self,
        project: Project,
        owner_id: str,
    ) -> SyncOperationResult:
        """Create or update the isolated Hindsight memory bank for a user's project."""
        bank_id = resolve_project_bank_id(project, owner_id)
        if not self.is_enabled:
            return SyncOperationResult(
                success=False,
                bank_id=bank_id,
                error="Hindsight integration is disabled.",
                disabled=True,
            )

        api_key = self._secret_api_key()
        try:
            client = await self._get_client()
            await client.acreate_bank(
                bank_id=bank_id,
                background=project.description,
            )
            return SyncOperationResult(
                success=True,
                bank_id=bank_id,
                synced_at=datetime.now(timezone.utc),
            )
        except Exception as exc:
            error_msg = _sanitize_error(exc, api_key)
            category, retryable, _ = _classify_exception(exc)
            logger.warning(
                "Hindsight bank provisioning failed for bank %s: %s",
                bank_id,
                error_msg,
            )
            return SyncOperationResult(
                success=False,
                bank_id=bank_id,
                error=error_msg,
                error_category=category,
                retryable=retryable,
            )

    async def retain_experience(
        self,
        experience: EngineeringExperience,
        project: Project,
        owner_id: str,
    ) -> SyncOperationResult:
        """Upsert an engineering experience into its project's Hindsight memory bank."""
        bank_id = resolve_project_bank_id(project, owner_id)
        document_id = build_experience_document_id(experience.id)

        if not self.is_enabled:
            return SyncOperationResult(
                success=False,
                bank_id=bank_id,
                document_id=document_id,
                error="Hindsight integration is disabled.",
                disabled=True,
                error_category="disabled",
                retryable=True,
            )

        api_key = self._secret_api_key()
        try:
            client = await self._get_client()
            response = await client.aretain(
                bank_id=bank_id,
                content=format_experience_content(experience, project),
                timestamp=experience.updated_at or experience.created_at,
                context=(
                    f"project:{project.name}; type:{experience.category}; "
                    f"status:{experience.verification_status}"
                ),
                document_id=document_id,
                metadata=build_experience_metadata(experience, project, owner_id),
                tags=build_experience_tags(experience, project, owner_id),
                update_mode="replace",
            )
            if not getattr(response, "success", False):
                return SyncOperationResult(
                    success=False,
                    bank_id=bank_id,
                    document_id=document_id,
                    error="Hindsight retain returned success=false.",
                    error_category="server_error",
                    retryable=True,
                )

            return SyncOperationResult(
                success=True,
                bank_id=bank_id,
                document_id=document_id,
                synced_at=datetime.now(timezone.utc),
            )
        except Exception as exc:
            error_msg = _sanitize_error(exc, api_key)
            category, retryable, _ = _classify_exception(exc)
            logger.warning(
                "Hindsight retain failed for experience %s in bank %s: %s",
                experience.id,
                bank_id,
                error_msg,
            )
            return SyncOperationResult(
                success=False,
                bank_id=bank_id,
                document_id=document_id,
                error=error_msg,
                error_category=category,
                retryable=retryable,
            )

    async def delete_experience_memory(
        self,
        experience_id: str,
        bank_id: str,
    ) -> SyncOperationResult:
        """Delete a retained experience document from Hindsight."""
        document_id = build_experience_document_id(experience_id)
        if not self.is_enabled:
            return SyncOperationResult(
                success=False,
                bank_id=bank_id,
                document_id=document_id,
                error="Hindsight integration is disabled.",
                disabled=True,
                error_category="disabled",
                retryable=True,
            )

        api_key = self._secret_api_key()
        try:
            client = await self._get_client()
            response = await client.documents.delete_document(
                bank_id=bank_id,
                document_id=document_id,
            )
            if not getattr(response, "success", False):
                return SyncOperationResult(
                    success=False,
                    bank_id=bank_id,
                    document_id=document_id,
                    error=getattr(response, "message", None)
                    or "Hindsight delete_document returned success=false.",
                    error_category="server_error",
                    retryable=True,
                )
            return SyncOperationResult(
                success=True,
                bank_id=bank_id,
                document_id=document_id,
                synced_at=datetime.now(timezone.utc),
            )
        except Exception as exc:
            category, retryable, already_missing = _classify_exception(
                exc, for_delete=True
            )
            if already_missing:
                return SyncOperationResult(
                    success=True,
                    bank_id=bank_id,
                    document_id=document_id,
                    synced_at=datetime.now(timezone.utc),
                    already_missing=True,
                )
            error_msg = _sanitize_error(exc, api_key)
            logger.warning(
                "Hindsight delete_document failed for %s in bank %s: %s",
                document_id,
                bank_id,
                error_msg,
            )
            return SyncOperationResult(
                success=False,
                bank_id=bank_id,
                document_id=document_id,
                error=error_msg,
                error_category=category,
                retryable=retryable,
            )

    async def delete_project_bank(self, bank_id: str) -> SyncOperationResult:
        """Delete an entire Hindsight memory bank when its project is deleted."""
        if not self.is_enabled:
            return SyncOperationResult(
                success=False,
                bank_id=bank_id,
                error="Hindsight integration is disabled.",
                disabled=True,
                error_category="disabled",
                retryable=True,
            )

        api_key = self._secret_api_key()
        try:
            client = await self._get_client()
            await client.adelete_bank(bank_id=bank_id)
            return SyncOperationResult(
                success=True,
                bank_id=bank_id,
                synced_at=datetime.now(timezone.utc),
            )
        except Exception as exc:
            category, retryable, already_missing = _classify_exception(
                exc, for_delete=True
            )
            if already_missing:
                return SyncOperationResult(
                    success=True,
                    bank_id=bank_id,
                    synced_at=datetime.now(timezone.utc),
                    already_missing=True,
                )
            error_msg = _sanitize_error(exc, api_key)
            logger.warning(
                "Hindsight adelete_bank failed for bank %s: %s",
                bank_id,
                error_msg,
            )
            return SyncOperationResult(
                success=False,
                bank_id=bank_id,
                error=error_msg,
                error_category=category,
                retryable=retryable,
            )

    async def recall_memories(
        self,
        *,
        owner_id: str,
        bank_ids: list[str],
        query: str,
        project_id: str | None = None,
        experience_type: str | None = None,
        technology: str | None = None,
        budget: Literal["low", "mid", "high"] | None = None,
        max_tokens: int = 4096,
    ) -> RecallSearchResult:
        """Recall memories from authorized user project banks with strict tag isolation."""
        if not self.is_enabled:
            return RecallSearchResult(
                success=False,
                error="Hindsight integration is disabled.",
                disabled=True,
            )

        clean_query = query.strip()
        if not clean_query or not bank_ids:
            return RecallSearchResult(success=True, items=[])

        tags = [f"user:{owner_id}"]
        if project_id:
            tags.append(f"project:{project_id}")
        if experience_type:
            tags.append(f"type:{experience_type}")
        if technology and technology.strip():
            tags.append(f"tech:{technology.strip().lower()}")

        effective_budget = budget or self._settings.hindsight_recall_budget
        api_key = self._secret_api_key()

        try:
            client = await self._get_client()
            responses = await asyncio.gather(
                *[
                    client.arecall(
                        bank_id=bank_id,
                        query=clean_query,
                        budget=effective_budget,
                        max_tokens=max_tokens,
                        tags=tags,
                        tags_match="all_strict",
                    )
                    for bank_id in bank_ids
                ],
                return_exceptions=True,
            )
        except Exception as exc:
            error_msg = _sanitize_error(exc, api_key)
            logger.warning("Hindsight recall failed: %s", error_msg)
            return RecallSearchResult(success=False, error=error_msg)

        recalled_items: list[RecalledMemoryItem] = []
        errors: list[str] = []

        for bank_id, resp in zip(bank_ids, responses, strict=True):
            if isinstance(resp, Exception):
                errors.append(_sanitize_error(resp, api_key))
                continue

            for result in getattr(resp, "results", []) or []:
                doc_id = getattr(result, "document_id", None)
                meta = dict(getattr(result, "metadata", None) or {})
                exp_id = meta.get("experience_id") or extract_experience_id(doc_id)
                recalled_items.append(
                    RecalledMemoryItem(
                        memory_id=str(getattr(result, "id", "")),
                        bank_id=bank_id,
                        document_id=doc_id,
                        experience_id=exp_id,
                        text=str(getattr(result, "text", "")),
                        fact_type=getattr(result, "type", None),
                        context=getattr(result, "context", None),
                        tags=list(getattr(result, "tags", None) or []),
                        metadata=meta,
                        score=_extract_score(result),
                    )
                )

        if errors and len(errors) == len(bank_ids):
            logger.warning("All Hindsight recall queries failed: %s", errors[0])
            return RecallSearchResult(success=False, error=errors[0])

        recalled_items.sort(
            key=lambda item: item.score if item.score is not None else -1.0,
            reverse=True,
        )
        return RecallSearchResult(
            success=True,
            items=recalled_items,
            error="; ".join(errors) if errors else None,
        )
