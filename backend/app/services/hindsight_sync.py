"""Durable outbox, sync revision guards, and background retry worker for Hindsight."""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Callable
from contextlib import suppress
from datetime import datetime, timedelta, timezone
from typing import Literal

from sqlalchemy import and_, or_, select, update
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.models.experience import EngineeringExperience
from app.models.hindsight_sync_job import HindsightSyncJob
from app.models.project import Project
from app.services.hindsight import (
    HindsightService,
    SyncOperationResult,
    apply_sync_result,
    build_experience_document_id,
    resolve_project_bank_id,
)

logger = logging.getLogger(__name__)

OperationType = Literal[
    "retain_experience",
    "delete_experience",
    "cleanup_old_bank",
    "delete_project_bank",
]

CLEANUP_OPERATION_TYPES = (
    "delete_experience",
    "cleanup_old_bank",
    "delete_project_bank",
)


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_backoff_seconds(
    attempt_count: int,
    base_seconds: float,
    max_seconds: float,
) -> float:
    """Compute bounded exponential backoff delay in seconds."""
    if attempt_count <= 0:
        return 0.0
    delay = base_seconds * (2 ** (attempt_count - 1))
    return float(min(max_seconds, max(0.0, delay)))


class HindsightSyncCoordinator:
    """Coordinates SQLite sync revisions, idempotent outbox jobs, and execution."""

    def __init__(
        self,
        *,
        hindsight_service: HindsightService,
        settings: Settings | None = None,
        worker_id: str | None = None,
    ) -> None:
        self._hindsight = hindsight_service
        self._settings = settings or getattr(hindsight_service, "_settings", None) or get_settings()
        self._worker_id = worker_id or f"worker-{uuid.uuid4().hex[:12]}"

    # --- Outbox Enqueue / Cancellation Helpers ---

    def _upsert_job(
        self,
        db: Session,
        *,
        owner_id: str,
        operation_type: OperationType,
        experience_id: str | None,
        project_id: str | None,
        bank_id: str,
        document_id: str | None,
        target_revision: int | None,
        dedupe_key: str,
        reset_to_pending: bool = True,
    ) -> HindsightSyncJob:
        now = _utc_now()
        job = db.scalar(
            select(HindsightSyncJob).where(HindsightSyncJob.dedupe_key == dedupe_key)
        )
        if job is None:
            job = HindsightSyncJob(
                owner_id=owner_id,
                operation_type=operation_type,
                experience_id=experience_id,
                project_id=project_id,
                bank_id=bank_id,
                document_id=document_id,
                target_revision=target_revision,
                dedupe_key=dedupe_key,
                status="pending",
                attempt_count=0,
                max_attempts=self._settings.hindsight_sync_max_attempts,
                next_retry_at=now,
            )
            db.add(job)
            return job

        job.owner_id = owner_id
        job.operation_type = operation_type
        job.experience_id = experience_id
        job.project_id = project_id
        job.bank_id = bank_id
        job.document_id = document_id
        job.target_revision = target_revision
        job.max_attempts = self._settings.hindsight_sync_max_attempts
        if reset_to_pending:
            job.status = "pending"
            job.attempt_count = 0
            job.next_retry_at = now
            job.locked_by = None
            job.locked_until = None
            job.error_category = None
            job.last_error = None
            job.completed_at = None
        db.add(job)
        return job

    def cancel_retain_jobs_for_experience(self, db: Session, experience_id: str) -> None:
        """Cancel any pending/failed retain jobs once an experience is deleted."""
        now = _utc_now()
        db.execute(
            update(HindsightSyncJob)
            .where(
                HindsightSyncJob.experience_id == experience_id,
                HindsightSyncJob.operation_type == "retain_experience",
                HindsightSyncJob.status.in_(["pending", "processing", "failed"]),
            )
            .values(
                status="cancelled",
                locked_by=None,
                locked_until=None,
                updated_at=now,
            )
        )

    def cancel_bank_jobs_for_project(
        self, db: Session, *, project_id: str, bank_id: str
    ) -> None:
        """Cancel per-document jobs superseded by deleting an entire project bank."""
        now = _utc_now()
        db.execute(
            update(HindsightSyncJob)
            .where(
                or_(
                    HindsightSyncJob.project_id == project_id,
                    HindsightSyncJob.bank_id == bank_id,
                ),
                HindsightSyncJob.operation_type.in_(
                    ["retain_experience", "delete_experience", "cleanup_old_bank"]
                ),
                HindsightSyncJob.status.in_(["pending", "processing", "failed"]),
            )
            .values(
                status="cancelled",
                locked_by=None,
                locked_until=None,
                updated_at=now,
            )
        )

    def enqueue_retain(
        self,
        db: Session,
        experience: EngineeringExperience,
        project: Project,
        owner_id: str,
        *,
        reset_to_pending: bool = True,
    ) -> HindsightSyncJob:
        """Enqueue an idempotent retain/upsert job pinned to experience.sync_revision."""
        bank_id = resolve_project_bank_id(project, owner_id)
        if project.hindsight_bank_id != bank_id:
            project.hindsight_bank_id = bank_id
            db.add(project)

        return self._upsert_job(
            db,
            owner_id=owner_id,
            operation_type="retain_experience",
            experience_id=experience.id,
            project_id=project.id,
            bank_id=bank_id,
            document_id=build_experience_document_id(experience.id),
            target_revision=experience.sync_revision,
            dedupe_key=f"retain:{experience.id}",
            reset_to_pending=reset_to_pending,
        )

    def enqueue_old_bank_cleanup(
        self,
        db: Session,
        *,
        owner_id: str,
        experience_id: str,
        old_project_id: str,
        old_bank_id: str,
    ) -> HindsightSyncJob:
        """Enqueue old-bank document cleanup after moving an experience across projects."""
        return self._upsert_job(
            db,
            owner_id=owner_id,
            operation_type="cleanup_old_bank",
            experience_id=experience_id,
            project_id=old_project_id,
            bank_id=old_bank_id,
            document_id=build_experience_document_id(experience_id),
            target_revision=None,
            dedupe_key=f"move_cleanup:{experience_id}:{old_bank_id}",
            reset_to_pending=True,
        )

    def enqueue_delete_experience(
        self,
        db: Session,
        *,
        owner_id: str,
        experience_id: str,
        project_id: str,
        bank_id: str,
    ) -> HindsightSyncJob:
        """Cancel retain work and queue idempotent Hindsight document deletion."""
        self.cancel_retain_jobs_for_experience(db, experience_id)
        return self._upsert_job(
            db,
            owner_id=owner_id,
            operation_type="delete_experience",
            experience_id=experience_id,
            project_id=project_id,
            bank_id=bank_id,
            document_id=build_experience_document_id(experience_id),
            target_revision=None,
            dedupe_key=f"delete_exp:{experience_id}:{bank_id}",
            reset_to_pending=True,
        )

    def enqueue_delete_project_bank(
        self,
        db: Session,
        *,
        owner_id: str,
        project_id: str,
        bank_id: str,
    ) -> HindsightSyncJob:
        """Supersede document jobs in a bank and queue idempotent bank deletion."""
        self.cancel_bank_jobs_for_project(db, project_id=project_id, bank_id=bank_id)
        return self._upsert_job(
            db,
            owner_id=owner_id,
            operation_type="delete_project_bank",
            experience_id=None,
            project_id=project_id,
            bank_id=bank_id,
            document_id=None,
            target_revision=None,
            dedupe_key=f"delete_bank:{bank_id}",
            reset_to_pending=True,
        )

    # --- Claiming & Execution ---

    def _try_claim_job(
        self,
        db: Session,
        job_id: str,
        *,
        ignore_retry_schedule: bool = False,
    ) -> HindsightSyncJob | None:
        now = _utc_now()
        lease_until = now + timedelta(seconds=self._settings.hindsight_sync_lease_seconds)

        if ignore_retry_schedule:
            eligibility = or_(
                HindsightSyncJob.status.in_(["pending", "failed"]),
                and_(
                    HindsightSyncJob.status == "processing",
                    HindsightSyncJob.locked_until.is_not(None),
                    HindsightSyncJob.locked_until <= now,
                ),
            )
        else:
            eligibility = or_(
                and_(
                    HindsightSyncJob.status == "pending",
                    HindsightSyncJob.next_retry_at <= now,
                ),
                and_(
                    HindsightSyncJob.status == "processing",
                    HindsightSyncJob.locked_until.is_not(None),
                    HindsightSyncJob.locked_until <= now,
                ),
            )

        stmt = (
            update(HindsightSyncJob)
            .where(HindsightSyncJob.id == job_id, eligibility)
            .values(
                status="processing",
                locked_by=self._worker_id,
                locked_until=lease_until,
                updated_at=now,
            )
        )
        result = db.execute(stmt)
        db.commit()
        if result.rowcount != 1:
            return None
        return db.get(HindsightSyncJob, job_id)

    def claim_next_due_job(self, db: Session) -> HindsightSyncJob | None:
        """Atomically claim one due pending job or expired-lease processing job."""
        now = _utc_now()
        candidate_ids = db.scalars(
            select(HindsightSyncJob.id)
            .where(
                or_(
                    and_(
                        HindsightSyncJob.status == "pending",
                        HindsightSyncJob.next_retry_at <= now,
                    ),
                    and_(
                        HindsightSyncJob.status == "processing",
                        HindsightSyncJob.locked_until.is_not(None),
                        HindsightSyncJob.locked_until <= now,
                    ),
                )
            )
            .order_by(HindsightSyncJob.next_retry_at.asc(), HindsightSyncJob.created_at.asc())
            .limit(10)
        ).all()

        for candidate_id in candidate_ids:
            claimed = self._try_claim_job(db, candidate_id)
            if claimed is not None:
                return claimed
        return None

    def _schedule_retry_or_fail(
        self,
        job: HindsightSyncJob,
        result: SyncOperationResult,
    ) -> None:
        now = _utc_now()
        if result.disabled:
            job.status = "pending"
            job.locked_by = None
            job.locked_until = None
            job.error_category = "disabled"
            job.last_error = result.error
            job.next_retry_at = now + timedelta(
                seconds=self._settings.hindsight_sync_poll_interval_seconds
            )
            return

        new_attempts = job.attempt_count + 1
        job.attempt_count = new_attempts
        job.locked_by = None
        job.locked_until = None
        job.error_category = result.error_category or "unexpected_error"
        job.last_error = result.error or "Hindsight operation failed."

        if result.retryable and new_attempts < job.max_attempts:
            delay = compute_backoff_seconds(
                new_attempts,
                self._settings.hindsight_sync_base_backoff_seconds,
                self._settings.hindsight_sync_max_backoff_seconds,
            )
            job.status = "pending"
            job.next_retry_at = now + timedelta(seconds=delay)
        else:
            job.status = "failed"

    def _mark_job_completed(self, job: HindsightSyncJob) -> None:
        now = _utc_now()
        job.status = "completed"
        job.locked_by = None
        job.locked_until = None
        job.error_category = None
        job.last_error = None
        job.completed_at = now

    def _mark_job_cancelled(self, job: HindsightSyncJob) -> None:
        job.status = "cancelled"
        job.locked_by = None
        job.locked_until = None

    async def execute_claimed_job(
        self,
        db: Session,
        job: HindsightSyncJob,
        *,
        max_convergence_passes: int = 3,
    ) -> bool:
        """Execute a claimed job with revision guards. Returns True if disabled."""
        op = job.operation_type

        if op in {"delete_experience", "cleanup_old_bank"}:
            result = await self._hindsight.delete_experience_memory(
                job.experience_id or "",
                job.bank_id,
            )
            fresh_job = db.get(HindsightSyncJob, job.id)
            if fresh_job is None or fresh_job.status == "cancelled":
                return result.disabled
            if result.success:
                self._mark_job_completed(fresh_job)
            else:
                self._schedule_retry_or_fail(fresh_job, result)
            db.add(fresh_job)
            db.commit()
            return result.disabled

        if op == "delete_project_bank":
            result = await self._hindsight.delete_project_bank(job.bank_id)
            fresh_job = db.get(HindsightSyncJob, job.id)
            if fresh_job is None or fresh_job.status == "cancelled":
                return result.disabled
            if result.success:
                self._mark_job_completed(fresh_job)
            else:
                self._schedule_retry_or_fail(fresh_job, result)
            db.add(fresh_job)
            db.commit()
            return result.disabled

        if op != "retain_experience":
            self._mark_job_cancelled(job)
            db.add(job)
            db.commit()
            return False

        # --- retain_experience with strict sync_revision concurrency guard ---
        disabled_seen = False
        for _ in range(max_convergence_passes):
            row = (
                db.execute(
                    select(EngineeringExperience, Project)
                    .join(Project, EngineeringExperience.project_id == Project.id)
                    .where(
                        EngineeringExperience.id == job.experience_id,
                        Project.owner_id == job.owner_id,
                    )
                ).first()
                if job.experience_id
                else None
            )
            if row is None:
                fresh_job = db.get(HindsightSyncJob, job.id)
                if fresh_job is not None:
                    self._mark_job_cancelled(fresh_job)
                    db.add(fresh_job)
                    db.commit()
                return False

            exp, proj = row[0], row[1]
            captured_revision = exp.sync_revision
            captured_project_id = exp.project_id
            captured_bank_id = resolve_project_bank_id(proj, job.owner_id)

            if not self._hindsight.is_enabled:
                disabled_res = SyncOperationResult(
                    success=False,
                    bank_id=captured_bank_id,
                    document_id=build_experience_document_id(exp.id),
                    error="Hindsight integration is disabled.",
                    disabled=True,
                    error_category="disabled",
                    retryable=True,
                )
                if exp.hindsight_sync_status != "synced":
                    exp.hindsight_sync_status = "pending"
                    db.add(exp)
                fresh_job = db.get(HindsightSyncJob, job.id)
                if fresh_job is not None:
                    self._schedule_retry_or_fail(fresh_job, disabled_res)
                    db.add(fresh_job)
                db.commit()
                return True

            if proj.hindsight_bank_id != captured_bank_id:
                proj.hindsight_bank_id = captured_bank_id
                db.add(proj)
                db.commit()
                db.refresh(proj)

            bank_res = await self._hindsight.ensure_project_bank(proj, job.owner_id)
            if not bank_res.success:
                sync_res = bank_res
            else:
                sync_res = await self._hindsight.retain_experience(
                    exp, proj, job.owner_id
                )

            if sync_res.disabled:
                disabled_seen = True

            # Re-read authoritative SQLite state after remote I/O finishes.
            db.expire_all()
            fresh_exp = db.get(EngineeringExperience, exp.id)
            fresh_proj = db.get(Project, fresh_exp.project_id) if fresh_exp else None
            fresh_job = db.get(HindsightSyncJob, job.id)

            if fresh_exp is None or fresh_proj is None or fresh_proj.owner_id != job.owner_id:
                if fresh_job is not None:
                    self._mark_job_cancelled(fresh_job)
                    db.add(fresh_job)
                    db.commit()
                return disabled_seen

            # Check if SQLite advanced to a newer revision while remote call ran.
            if (
                fresh_exp.sync_revision != captured_revision
                or fresh_exp.project_id != captured_project_id
            ):
                if sync_res.success:
                    # Stale operation succeeded in Hindsight and may have overwritten
                    # a newer edit in Hindsight Cloud; mark pending and converge
                    # immediately to the newest SQLite revision.
                    fresh_exp.hindsight_sync_status = "pending"
                    fresh_exp.hindsight_sync_error = None
                    db.add(fresh_exp)
                    if fresh_job is not None:
                        fresh_job.project_id = fresh_proj.id
                        fresh_job.bank_id = resolve_project_bank_id(
                            fresh_proj, job.owner_id
                        )
                        fresh_job.target_revision = fresh_exp.sync_revision
                        fresh_job.attempt_count = 0
                        fresh_job.error_category = None
                        fresh_job.last_error = None
                        db.add(fresh_job)
                    db.commit()
                    continue

                # Stale operation failed without changing Hindsight; never overwrite
                # newer revision's status or error. If newest revision isn't synced yet,
                # leave job queued for newest revision.
                if fresh_job is not None:
                    if fresh_exp.hindsight_sync_status == "synced":
                        self._mark_job_completed(fresh_job)
                    else:
                        fresh_job.status = "pending"
                        fresh_job.project_id = fresh_proj.id
                        fresh_job.bank_id = resolve_project_bank_id(
                            fresh_proj, job.owner_id
                        )
                        fresh_job.target_revision = fresh_exp.sync_revision
                        fresh_job.locked_by = None
                        fresh_job.locked_until = None
                        fresh_job.next_retry_at = _utc_now()
                    db.add(fresh_job)
                db.commit()
                return disabled_seen

            # Same revision: apply result guarded by conditional sync_revision check.
            if sync_res.disabled:
                apply_sync_result(fresh_exp, fresh_proj, sync_res)
                db.add(fresh_exp)
                if fresh_job is not None:
                    self._schedule_retry_or_fail(fresh_job, sync_res)
                    db.add(fresh_job)
                db.commit()
                return True

            if sync_res.success:
                synced_at = sync_res.synced_at or _utc_now()
                update_res = db.execute(
                    update(EngineeringExperience)
                    .where(
                        EngineeringExperience.id == fresh_exp.id,
                        EngineeringExperience.sync_revision == captured_revision,
                    )
                    .values(
                        hindsight_memory_id=sync_res.document_id,
                        hindsight_synced_at=synced_at,
                        hindsight_sync_status="synced",
                        hindsight_sync_error=None,
                    )
                )
                if fresh_proj.hindsight_bank_id != sync_res.bank_id:
                    fresh_proj.hindsight_bank_id = sync_res.bank_id
                    db.add(fresh_proj)

                if update_res.rowcount == 1:
                    if fresh_job is not None:
                        self._mark_job_completed(fresh_job)
                        db.add(fresh_job)
                    db.commit()
                    db.refresh(fresh_exp)
                    return False

                # Another commit incremented sync_revision right at the commit boundary.
                db.commit()
                continue

            # Failed at same revision: record failure guarded by sync_revision.
            db.execute(
                update(EngineeringExperience)
                .where(
                    EngineeringExperience.id == fresh_exp.id,
                    EngineeringExperience.sync_revision == captured_revision,
                )
                .values(
                    hindsight_sync_status="failed",
                    hindsight_sync_error=sync_res.error or "Hindsight sync failed.",
                )
            )
            if fresh_job is not None:
                self._schedule_retry_or_fail(fresh_job, sync_res)
                db.add(fresh_job)
            db.commit()
            db.refresh(fresh_exp)
            return False

        # Exceeded convergence passes during rapid concurrent edits; keep job pending.
        fresh_job = db.get(HindsightSyncJob, job.id)
        if fresh_job is not None and fresh_job.status == "processing":
            fresh_job.status = "pending"
            fresh_job.locked_by = None
            fresh_job.locked_until = None
            fresh_job.next_retry_at = _utc_now()
            db.add(fresh_job)
            db.commit()
        return disabled_seen

    async def process_job_now(
        self,
        db: Session,
        job_id: str,
        *,
        ignore_retry_schedule: bool = True,
    ) -> bool:
        """Claim and execute a specific outbox job immediately. Returns True if disabled."""
        claimed = self._try_claim_job(
            db, job_id, ignore_retry_schedule=ignore_retry_schedule
        )
        if claimed is None:
            return not self._hindsight.is_enabled
        return await self.execute_claimed_job(db, claimed)

    async def sync_experience_now(
        self,
        db: Session,
        experience: EngineeringExperience,
        project: Project,
        owner_id: str,
    ) -> bool:
        """Enqueue a retain job for experience and attempt immediate synchronization."""
        job = self.enqueue_retain(db, experience, project, owner_id, reset_to_pending=True)
        db.commit()
        job_id = job.id
        disabled = await self.process_job_now(db, job_id, ignore_retry_schedule=True)
        db.refresh(experience)
        db.refresh(project)
        return disabled

    async def run_due_jobs(self, db: Session, *, max_jobs: int = 25) -> int:
        """Claim and process up to max_jobs due jobs sequentially."""
        processed = 0
        for _ in range(max_jobs):
            claimed = self.claim_next_due_job(db)
            if claimed is None:
                break
            await self.execute_claimed_job(db, claimed)
            processed += 1
        return processed


class HindsightSyncWorker:
    """Lightweight asyncio background worker draining hindsight_sync_jobs."""

    def __init__(
        self,
        *,
        session_factory: Callable[[], Session],
        hindsight_service: HindsightService,
        settings: Settings | None = None,
        worker_id: str | None = None,
    ) -> None:
        self._session_factory = session_factory
        self._hindsight = hindsight_service
        self._settings = settings or get_settings()
        self._coordinator = HindsightSyncCoordinator(
            hindsight_service=hindsight_service,
            settings=self._settings,
            worker_id=worker_id,
        )
        self._stop_event = asyncio.Event()
        self._task: asyncio.Task[None] | None = None

    async def run_once(self, *, max_jobs: int = 25) -> int:
        """Drain currently due outbox jobs once (ideal for deterministic testing)."""
        if not self._hindsight.is_enabled:
            return 0
        db = self._session_factory()
        try:
            return await self._coordinator.run_due_jobs(db, max_jobs=max_jobs)
        finally:
            db.close()

    async def _loop(self) -> None:
        interval = float(self._settings.hindsight_sync_poll_interval_seconds)
        while not self._stop_event.is_set():
            try:
                await self.run_once(max_jobs=25)
            except Exception as exc:
                logger.warning(
                    "HindsightSyncWorker iteration error (%s): %s",
                    type(exc).__name__,
                    str(exc)[:200],
                )
            with suppress(TimeoutError, asyncio.TimeoutError):
                await asyncio.wait_for(self._stop_event.wait(), timeout=interval)

    def start(self) -> None:
        """Start background polling task idempotently."""
        if self._task is not None and not self._task.done():
            return
        self._stop_event.clear()
        self._task = asyncio.create_task(self._loop(), name="hindsight-sync-worker")

    async def stop(self) -> None:
        """Signal the background worker to stop and await clean shutdown."""
        self._stop_event.set()
        if self._task is not None:
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            finally:
                self._task = None
