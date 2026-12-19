"""Tests for Phase 6 (2K.1): Hindsight sync revisions, durable outbox, worker recovery, and observability."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, select, text
from sqlalchemy.orm import Session, sessionmaker

from app.api.deps import get_hindsight_service
from app.core.config import Settings
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.models.experience import EngineeringExperience
from app.models.hindsight_sync_job import HindsightSyncJob
from app.models.project import Project
from app.schemas.agent import AgentOutcomeRequest
from app.services.agent import AgentService
from app.services.hindsight import (
    HindsightService,
    SyncOperationResult,
    build_experience_document_id,
)
from app.services.hindsight_sync import (
    HindsightSyncCoordinator,
    HindsightSyncWorker,
    compute_backoff_seconds,
)


class _DummyHttpError(Exception):
    def __init__(self, status_code: int, message: str) -> None:
        super().__init__(message)
        self.status = status_code
        self.status_code = status_code


class _FakeDocumentsApi:
    def __init__(self, parent: ControlledFakeHindsightClient) -> None:
        self._parent = parent

    async def delete_document(self, *, bank_id: str, document_id: str) -> SimpleNamespace:
        self._parent.delete_doc_calls.append((bank_id, document_id))
        if self._parent.fail_delete_document is not None:
            raise self._parent.fail_delete_document
        self._parent.stored_documents.pop((bank_id, document_id), None)
        return SimpleNamespace(
            success=True,
            message="deleted",
            document_id=document_id,
            memory_units_deleted=1,
        )


class _FakeMonitoringApi:
    async def get_readiness(self) -> dict[str, str]:
        return {"status": "healthy", "database": "connected"}


class ControlledFakeHindsightClient:
    """Async-controllable fake matching hindsight-client 1.3.2 methods and attributes."""

    def __init__(self) -> None:
        self.banks: dict[str, dict[str, Any]] = {}
        self.stored_documents: dict[tuple[str, str], dict[str, Any]] = {}
        self.documents = _FakeDocumentsApi(self)
        self.monitoring = _FakeMonitoringApi()
        self.fail_create_bank: Exception | None = None
        self.fail_retain: Exception | None = None
        self.fail_delete_document: Exception | None = None
        self.fail_delete_bank: Exception | None = None
        self.retain_hook: Any = None
        self.retain_calls: list[tuple[str, str, str]] = []
        self.delete_doc_calls: list[tuple[str, str]] = []
        self.delete_bank_calls: list[str] = []
        self.closed = False

    async def aget_version(self) -> SimpleNamespace:
        return SimpleNamespace(api_version="1.3.0")

    async def acreate_bank(
        self,
        *,
        bank_id: str,
        name: str | None = None,
        retain_mission: str | None = None,
        enable_background: bool | None = None,
        **_: Any,
    ) -> SimpleNamespace:
        if self.fail_create_bank is not None:
            raise self.fail_create_bank
        self.banks[bank_id] = {"bank_id": bank_id, "name": name}
        return SimpleNamespace(bank_id=bank_id, name=name)

    async def aretain(
        self,
        *,
        bank_id: str,
        content: str,
        document_id: str | None = None,
        metadata: dict[str, str] | None = None,
        context: str | None = None,
        **_: Any,
    ) -> SimpleNamespace:
        doc_id = document_id or "auto-doc"
        self.retain_calls.append((bank_id, doc_id, content))
        if self.retain_hook is not None:
            hook_res = self.retain_hook(bank_id, doc_id, content, metadata)
            if asyncio.iscoroutine(hook_res):
                await hook_res
        if self.fail_retain is not None:
            raise self.fail_retain
        self.stored_documents[(bank_id, doc_id)] = {
            "bank_id": bank_id,
            "document_id": doc_id,
            "content": content,
            "metadata": dict(metadata or {}),
            "context": context,
        }
        return SimpleNamespace(success=True, bank_id=bank_id, document_id=doc_id, items_count=1)

    async def adelete_bank(self, *, bank_id: str) -> SimpleNamespace:
        self.delete_bank_calls.append(bank_id)
        if self.fail_delete_bank is not None:
            raise self.fail_delete_bank
        self.banks.pop(bank_id, None)
        for key in [k for k in self.stored_documents if k[0] == bank_id]:
            self.stored_documents.pop(key, None)
        return SimpleNamespace(success=True)

    async def aclose(self) -> None:
        self.closed = True


class _DummyLLMProvider:
    @property
    def is_enabled(self) -> bool:
        return False

    @property
    def is_configured(self) -> bool:
        return False

    @property
    def provider_name(self) -> str:
        return "mock"

    @property
    def model_name(self) -> str:
        return "mock-model"


def _make_settings(
    db_path: Path,
    *,
    max_attempts: int = 4,
    base_backoff: float = 1.0,
    max_backoff: float = 30.0,
    lease_seconds: float = 60.0,
    enabled: bool = True,
) -> Settings:
    return Settings(
        database_url=f"sqlite:///{db_path}",
        jwt_secret_key="test-sync-reliability-secret-key-at-least-32-chars",
        hindsight_enabled=enabled,
        hindsight_base_url="https://api.hindsight.vectorize.io",
        hindsight_api_key="hs_secret_token_should_never_leak_987654321",
        hindsight_sync_worker_enabled=False,
        hindsight_sync_poll_interval_seconds=1.0,
        hindsight_sync_max_attempts=max_attempts,
        hindsight_sync_base_backoff_seconds=base_backoff,
        hindsight_sync_max_backoff_seconds=max_backoff,
        hindsight_sync_lease_seconds=lease_seconds,
    )


def _setup_test_env(tmp_path: Path, **setting_kwargs: Any):
    db_path = tmp_path / "sync_reliability.db"
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(bind=engine)
    run_migrations(engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    settings = _make_settings(db_path, **setting_kwargs)
    fake_client = ControlledFakeHindsightClient()
    hindsight_service = HindsightService(
        settings=settings,
        client_factory=lambda _s: fake_client,
    )

    app = create_app()

    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_hindsight_service] = lambda: hindsight_service
    client = TestClient(app)
    return client, SessionLocal, engine, fake_client, hindsight_service, settings


def _register_and_auth(client: TestClient, email: str, name: str) -> tuple[dict[str, str], str]:
    username = email.split("@", 1)[0].replace(".", "_")
    resp = client.post(
        "/api/auth/register",
        json={
            "username": username,
            "email": email,
            "full_name": name,
            "password": "SecurePassword123!",
        },
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, data["user"]["id"]


def _create_project(client: TestClient, headers: dict[str, str], name: str) -> dict[str, Any]:
    resp = client.post(
        "/api/projects",
        headers=headers,
        json={"name": name, "description": f"{name} desc", "technologies": ["Python"]},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_migration_0017_adds_sync_revision_and_outbox_table(tmp_path: Path) -> None:
    """Migration 0017 safely adds sync_revision and hindsight_sync_jobs to legacy DBs."""
    legacy_db = tmp_path / "legacy_pre_0017.db"
    engine = create_engine(
        f"sqlite:///{legacy_db}",
        connect_args={"check_same_thread": False},
    )
    from app.models.user import User

    Base.metadata.create_all(bind=engine)
    with Session(engine) as s:
        s.add(User(id="u1", email="a@test.dev", username="alex", full_name="Alex", password_hash="hash"))
        s.add(Project(id="p1", owner_id="u1", name="Proj", slug="proj", description="Desc", technologies=[]))
        s.commit()

    with engine.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS hindsight_sync_jobs"))
        conn.execute(text("DROP TABLE IF EXISTS engineering_experiences"))
        conn.execute(
            text(
                """
                CREATE TABLE engineering_experiences (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    author_id TEXT,
                    title TEXT NOT NULL,
                    category TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    problem_context TEXT,
                    implementation_details TEXT,
                    tags TEXT NOT NULL DEFAULT '[]',
                    verification_status TEXT NOT NULL DEFAULT 'unverified',
                    resolution TEXT,
                    source_type TEXT NOT NULL DEFAULT 'manual',
                    source_ref TEXT,
                    hindsight_memory_id TEXT,
                    hindsight_synced_at DATETIME,
                    hindsight_sync_status TEXT NOT NULL DEFAULT 'pending',
                    hindsight_sync_error TEXT,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
        )
        conn.execute(
            text(
                "INSERT INTO engineering_experiences (id, project_id, author_id, title, category, summary) "
                "VALUES ('e1', 'p1', 'u1', 'Legacy Lesson', 'bug', 'Preserve me')"
            )
        )

    run_migrations(engine)
    inspector = inspect(engine)
    exp_cols = {c["name"] for c in inspector.get_columns("engineering_experiences")}
    assert "sync_revision" in exp_cols
    assert inspector.has_table("hindsight_sync_jobs")

    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT title, sync_revision FROM engineering_experiences WHERE id = 'e1'")
        ).first()
        assert row is not None
        assert row[0] == "Legacy Lesson"
        assert row[1] == 1


def test_successful_retain_revision_increment_and_idempotent_noop(tmp_path: Path) -> None:
    """Create sets sync_revision=1; content changes bump sync_revision; unchanged PATCH does not."""
    client, SessionLocal, _, fake_client, _, _ = _setup_test_env(tmp_path)
    headers, _ = _register_and_auth(client, "rev@devrecall.dev", "Rev User")
    proj = _create_project(client, headers, "Alpha")

    create_resp = client.post(
        "/api/experiences",
        headers=headers,
        json={
            "project_id": proj["id"],
            "title": "JWT Refresh Bug",
            "experience_type": "bug",
            "description": "Original summary v1",
            "technologies": ["FastAPI"],
            "verification_status": "unverified",
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    created = create_resp.json()
    assert created["sync_revision"] == 1
    assert created["hindsight_sync_status"] == "synced"

    # Unchanged PATCH should keep sync_revision=1 and avoid spurious retain calls.
    calls_before_noop = len(fake_client.retain_calls)
    noop_resp = client.patch(
        f"/api/experiences/{created['id']}",
        headers=headers,
        json={"title": "JWT Refresh Bug"},
    )
    assert noop_resp.status_code == 200
    assert noop_resp.json()["sync_revision"] == 1
    assert len(fake_client.retain_calls) == calls_before_noop

    # Meaningful content update increments sync_revision to 2 and updates Hindsight.
    upd_resp = client.patch(
        f"/api/experiences/{created['id']}",
        headers=headers,
        json={"description": "Updated root cause v2", "verification_status": "verified"},
    )
    assert upd_resp.status_code == 200
    updated = upd_resp.json()
    assert updated["sync_revision"] == 2
    assert updated["hindsight_sync_status"] == "synced"

    bank_id = proj["hindsight_bank_id"]
    doc_id = build_experience_document_id(created["id"])
    assert "Updated root cause v2" in fake_client.stored_documents[(bank_id, doc_id)]["content"]

    with SessionLocal() as db:
        job = db.scalar(
            select(HindsightSyncJob).where(
                HindsightSyncJob.experience_id == created["id"],
                HindsightSyncJob.operation_type == "retain_experience",
            )
        )
        assert job is not None
        assert job.status == "completed"
        assert job.target_revision == 2


def test_failed_retain_schedules_backoff_and_recovers_via_worker_and_permanent_errors(
    tmp_path: Path,
) -> None:
    """Failed retain queues bounded exponential backoff, respects schedule, and dead-letters permanent errors."""
    assert compute_backoff_seconds(1, 5.0, 300.0) == 5.0
    assert compute_backoff_seconds(3, 5.0, 300.0) == 20.0
    assert compute_backoff_seconds(10, 5.0, 300.0) == 300.0

    client, SessionLocal, _, fake_client, hindsight_service, settings = _setup_test_env(
        tmp_path, max_attempts=3, base_backoff=10.0, max_backoff=60.0
    )
    headers, _ = _register_and_auth(client, "retry@devrecall.dev", "Retry User")
    proj = _create_project(client, headers, "RetryProj")

    # Include a secret-like Bearer token inside exception message to assert sanitization in job logs.
    fake_client.fail_retain = _DummyHttpError(
        503,
        "503 Service Unavailable with Bearer hs_secret_token_should_never_leak_987654321",
    )

    resp = client.post(
        "/api/experiences",
        headers=headers,
        json={
            "project_id": proj["id"],
            "title": "Outage Resilient Memory",
            "experience_type": "solution",
            "description": "Queued during 503 outage",
            "technologies": ["SQLite"],
            "verification_status": "verified",
        },
    )
    assert resp.status_code == 201
    exp = resp.json()
    assert exp["hindsight_sync_status"] == "failed"

    with SessionLocal() as db:
        job = db.scalar(
            select(HindsightSyncJob).where(
                HindsightSyncJob.experience_id == exp["id"],
                HindsightSyncJob.operation_type == "retain_experience",
            )
        )
        assert job is not None
        assert job.status == "pending"
        assert job.attempt_count == 1
        assert job.error_category == "server_error"
        assert "hs_secret_token_should_never_leak" not in (job.last_error or "")
        assert "Outage Resilient Memory" not in (job.last_error or "")

    # Worker run before next_retry_at is due should NOT run the job yet.
    worker = HindsightSyncWorker(
        session_factory=SessionLocal,
        hindsight_service=hindsight_service,
        settings=settings,
    )
    processed_early = asyncio.run(worker.run_once())
    assert processed_early == 0

    # Simulate due retry time & Hindsight recovery.
    with SessionLocal() as db:
        job = db.scalar(
            select(HindsightSyncJob).where(HindsightSyncJob.experience_id == exp["id"])
        )
        assert job is not None
        job.next_retry_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.add(job)
        db.commit()

    fake_client.fail_retain = None
    processed = asyncio.run(worker.run_once())
    assert processed == 1

    fetched = client.get(f"/api/experiences/{exp['id']}", headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["hindsight_sync_status"] == "synced"

    # Permanent 400 validation error dead-letters immediately after attempt without endless retry.
    fake_client.fail_retain = _DummyHttpError(400, "400 Bad Request invalid payload")
    upd = client.patch(
        f"/api/experiences/{exp['id']}",
        headers=headers,
        json={"description": "Permanent 400 error test"},
    )
    assert upd.status_code == 200
    assert upd.json()["hindsight_sync_status"] == "failed"

    with SessionLocal() as db:
        job = db.scalar(
            select(HindsightSyncJob).where(HindsightSyncJob.experience_id == exp["id"])
        )
        assert job is not None
        assert job.status == "failed"
        assert job.error_category == "permanent_client_error"

    # Manual sync endpoint still recovers even from permanently failed job once issue is resolved.
    fake_client.fail_retain = None
    manual_sync = client.post(f"/api/experiences/{exp['id']}/sync", headers=headers)
    assert manual_sync.status_code == 200
    assert manual_sync.json()["hindsight_sync_status"] == "synced"


def test_failed_deletion_retries_via_outbox_and_treats_404_as_idempotent(tmp_path: Path) -> None:
    """Deleting during outage queues a delete tombstone, cancels retains, and treats 404 as clean completion."""
    client, SessionLocal, _, fake_client, hindsight_service, settings = _setup_test_env(tmp_path)
    headers, _ = _register_and_auth(client, "del@devrecall.dev", "Del User")
    proj = _create_project(client, headers, "DelProj")

    create_resp = client.post(
        "/api/experiences",
        headers=headers,
        json={
            "project_id": proj["id"],
            "title": "To Delete Offline",
            "experience_type": "limitation",
            "description": "Will be deleted while Hindsight is down",
            "technologies": ["Docker"],
            "verification_status": "unverified",
        },
    )
    assert create_resp.status_code == 201
    exp_id = create_resp.json()["id"]
    bank_id = proj["hindsight_bank_id"]
    doc_id = build_experience_document_id(exp_id)
    assert (bank_id, doc_id) in fake_client.stored_documents

    # Delete fails remotely (timeout/503) -> SQLite delete MUST succeed immediately.
    fake_client.fail_delete_document = _DummyHttpError(503, "503 Hindsight unreachable")
    del_resp = client.delete(f"/api/experiences/{exp_id}", headers=headers)
    assert del_resp.status_code == 204
    assert client.get(f"/api/experiences/{exp_id}", headers=headers).status_code == 404

    with SessionLocal() as db:
        retain_job = db.scalar(
            select(HindsightSyncJob).where(
                HindsightSyncJob.experience_id == exp_id,
                HindsightSyncJob.operation_type == "retain_experience",
            )
        )
        del_job = db.scalar(
            select(HindsightSyncJob).where(
                HindsightSyncJob.experience_id == exp_id,
                HindsightSyncJob.operation_type == "delete_experience",
            )
        )
        assert retain_job is not None and retain_job.status == "completed"
        assert del_job is not None and del_job.status == "pending"

        del_job.next_retry_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.add(del_job)
        db.commit()

    # Suppose remote document was already removed (404): idempotent delete treats 404 as clean success.
    fake_client.stored_documents.pop((bank_id, doc_id), None)
    fake_client.fail_delete_document = _DummyHttpError(404, "404 Document Not Found")
    worker = HindsightSyncWorker(
        session_factory=SessionLocal,
        hindsight_service=hindsight_service,
        settings=settings,
    )
    assert asyncio.run(worker.run_once()) == 1

    with SessionLocal() as db:
        del_job = db.scalar(
            select(HindsightSyncJob).where(
                HindsightSyncJob.experience_id == exp_id,
                HindsightSyncJob.operation_type == "delete_experience",
            )
        )
        assert del_job is not None
        assert del_job.status == "completed"


def test_project_move_retains_new_bank_and_retries_old_bank_cleanup(tmp_path: Path) -> None:
    """Moving an experience across projects enqueues old-bank cleanup and retries if cleanup fails."""
    client, SessionLocal, _, fake_client, hindsight_service, settings = _setup_test_env(tmp_path)
    headers, _ = _register_and_auth(client, "move@devrecall.dev", "Move User")
    proj_a = _create_project(client, headers, "Project A")
    proj_b = _create_project(client, headers, "Project B")

    create_resp = client.post(
        "/api/experiences",
        headers=headers,
        json={
            "project_id": proj_a["id"],
            "title": "Cross-Project Lesson",
            "experience_type": "decision",
            "description": "Started in A, moved to B",
            "technologies": ["React"],
            "verification_status": "verified",
        },
    )
    assert create_resp.status_code == 201
    exp = create_resp.json()
    doc_id = build_experience_document_id(exp["id"])
    assert (proj_a["hindsight_bank_id"], doc_id) in fake_client.stored_documents

    # Fail old-bank delete during PATCH while allowing retain into Project B.
    fake_client.fail_delete_document = _DummyHttpError(502, "502 Bad Gateway")
    move_resp = client.patch(
        f"/api/experiences/{exp['id']}",
        headers=headers,
        json={"project_id": proj_b["id"]},
    )
    assert move_resp.status_code == 200
    moved = move_resp.json()
    assert moved["project_id"] == proj_b["id"]
    assert moved["sync_revision"] == 2
    assert moved["hindsight_sync_status"] == "synced"
    assert (proj_b["hindsight_bank_id"], doc_id) in fake_client.stored_documents
    assert (proj_a["hindsight_bank_id"], doc_id) in fake_client.stored_documents

    dash_before = client.get("/api/dashboard", headers=headers).json()
    assert dash_before["memory_sync"]["pending_cleanup_count"] == 1

    with SessionLocal() as db:
        cleanup_job = db.scalar(
            select(HindsightSyncJob).where(
                HindsightSyncJob.experience_id == exp["id"],
                HindsightSyncJob.operation_type == "cleanup_old_bank",
            )
        )
        assert cleanup_job is not None
        assert cleanup_job.status == "pending"
        cleanup_job.next_retry_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.add(cleanup_job)
        db.commit()

    fake_client.fail_delete_document = None
    worker = HindsightSyncWorker(
        session_factory=SessionLocal,
        hindsight_service=hindsight_service,
        settings=settings,
    )
    assert asyncio.run(worker.run_once()) == 1

    assert (proj_a["hindsight_bank_id"], doc_id) not in fake_client.stored_documents
    assert (proj_b["hindsight_bank_id"], doc_id) in fake_client.stored_documents
    dash_after = client.get("/api/dashboard", headers=headers).json()
    assert dash_after["memory_sync"]["pending_cleanup_count"] == 0


def test_concurrent_out_of_order_edits_converge_to_latest_revision(tmp_path: Path) -> None:
    """Stale in-flight retain never overwrites newer SQLite sync_revision; Hindsight converges to latest."""
    client, SessionLocal, _, fake_client, hindsight_service, settings = _setup_test_env(tmp_path)
    headers, owner_id = _register_and_auth(client, "race@devrecall.dev", "Race User")
    proj = _create_project(client, headers, "RaceProj")

    with SessionLocal() as db:
        exp = EngineeringExperience(
            project_id=proj["id"],
            author_id=owner_id,
            title="Concurrent Edit Memory",
            category="implementation",
            summary="revision-1 stale content",
            tags=["Async"],
            verification_status="unverified",
            source_type="manual",
            hindsight_sync_status="pending",
            sync_revision=1,
        )
        db.add(exp)
        db.commit()
        db.refresh(exp)
        exp_id = exp.id

    # While revision 1's remote retain is in flight, SQLite commits revision 2.
    injected = {"done": False}

    def bump_sqlite_during_rev1(_bank_id: str, _doc_id: str, _content: str, _metadata: Any) -> None:
        if injected["done"]:
            return
        injected["done"] = True
        with SessionLocal() as concurrent_db:
            concurrent_exp = concurrent_db.get(EngineeringExperience, exp_id)
            assert concurrent_exp is not None
            concurrent_exp.summary = "revision-2 authoritative latest content"
            concurrent_exp.sync_revision = 2
            concurrent_exp.hindsight_sync_status = "pending"
            concurrent_db.add(concurrent_exp)
            concurrent_db.commit()

    fake_client.retain_hook = bump_sqlite_during_rev1

    coordinator = HindsightSyncCoordinator(hindsight_service=hindsight_service, settings=settings)
    with SessionLocal() as db:
        exp_obj = db.get(EngineeringExperience, exp_id)
        proj_obj = db.get(Project, proj["id"])
        assert exp_obj is not None and proj_obj is not None
        asyncio.run(coordinator.sync_experience_now(db, exp_obj, proj_obj, owner_id))
        db.refresh(exp_obj)
        assert exp_obj.sync_revision == 2
        assert exp_obj.hindsight_sync_status == "synced"

    # Hindsight MUST hold rev-2 content (and two retains occurred: stale rev-1 then convergence rev-2).
    doc_id = build_experience_document_id(exp_id)
    assert len(fake_client.retain_calls) == 2
    stored_doc = fake_client.stored_documents[(proj["hindsight_bank_id"], doc_id)]
    assert "revision-2 authoritative latest content" in stored_doc["content"]
    assert "revision-1 stale content" not in stored_doc["content"]

    # Also test: stale failure must NEVER overwrite a newer revision that is already synced.
    stale_check_done = {"done": False}

    def mark_rev3_synced_mid_flight(_bank_id: str, _doc_id: str, _content: str, _metadata: Any) -> None:
        if stale_check_done["done"]:
            return
        stale_check_done["done"] = True
        with SessionLocal() as concurrent_db:
            concurrent_exp = concurrent_db.get(EngineeringExperience, exp_id)
            assert concurrent_exp is not None
            concurrent_exp.summary = "revision-3 already synced elsewhere"
            concurrent_exp.sync_revision = 3
            concurrent_exp.hindsight_sync_status = "synced"
            concurrent_exp.hindsight_sync_error = None
            concurrent_db.add(concurrent_exp)
            concurrent_db.commit()

    fake_client.retain_hook = mark_rev3_synced_mid_flight
    fake_client.fail_retain = _DummyHttpError(503, "503 stale request failed")
    with SessionLocal() as db:
        exp_obj = db.get(EngineeringExperience, exp_id)
        proj_obj = db.get(Project, proj["id"])
        assert exp_obj is not None and proj_obj is not None
        exp_obj.hindsight_sync_status = "pending"
        db.add(exp_obj)
        db.commit()
        asyncio.run(coordinator.sync_experience_now(db, exp_obj, proj_obj, owner_id))
        db.refresh(exp_obj)
        assert exp_obj.sync_revision == 3
        assert exp_obj.hindsight_sync_status == "synced"
        assert exp_obj.hindsight_sync_error is None


def test_hindsight_outage_across_crud_and_agent_outcome_then_worker_converges(
    tmp_path: Path,
) -> None:
    """Create, update, AgentService.record_outcome, and delete succeed in SQLite during outage and converge later."""
    client, SessionLocal, _, fake_client, hindsight_service, settings = _setup_test_env(tmp_path)
    headers, owner_id = _register_and_auth(client, "agentoutage@devrecall.dev", "Agent Outage")
    proj = _create_project(client, headers, "OutageProj")

    fake_client.fail_create_bank = _DummyHttpError(503, "503 outage")
    fake_client.fail_retain = _DummyHttpError(503, "503 outage")

    # 1. Create during outage
    c1 = client.post(
        "/api/experiences",
        headers=headers,
        json={
            "project_id": proj["id"],
            "title": "Outage Created",
            "experience_type": "bug",
            "description": "Created offline",
            "technologies": ["FastAPI"],
            "verification_status": "unverified",
        },
    )
    assert c1.status_code == 201
    exp_id = c1.json()["id"]
    assert c1.json()["hindsight_sync_status"] == "failed"

    # 2. Agent outcome creates/updates experience during outage
    with SessionLocal() as db:
        from app.models.agent_run import AgentRun
        from app.models.user import User

        user = db.get(User, owner_id)
        assert user is not None
        run = AgentRun(
            owner_id=owner_id,
            project_id=proj["id"],
            problem_statement="Fix flaky auth middleware",
            problem_understanding_json={
                "summary": "Auth middleware check",
                "core_goal": "Stabilize auth middleware",
                "key_constraints": [],
                "search_query_used": "auth middleware",
            },
            recalled_experience_ids=[],
            evidence_json=[],
            recommended_action="ADAPT",
            confidence="medium",
            confidence_reason="Test confidence reason",
            recommendation="Use existing JWT helper",
            reasoning="Matches existing pattern",
            risks_and_limitations=[],
            llm_provider="mock",
            llm_model="mock-model",
            outcome_status="pending",
        )
        db.add(run)
        db.commit()
        db.refresh(run)

        agent_service = AgentService(
            llm_provider=_DummyLLMProvider(),  # type: ignore[arg-type]
            hindsight_service=hindsight_service,
        )
        outcome_res = asyncio.run(
            agent_service.record_outcome(
                db,
                user,
                run.id,
                AgentOutcomeRequest(
                    outcome_status="successfully_tested",
                    target_experience_id=exp_id,
                    outcome_notes="Verified in staging",
                ),
            )
        )
        assert outcome_res.outcome_experience_id == exp_id

        updated_exp = db.get(EngineeringExperience, exp_id)
        assert updated_exp is not None
        assert updated_exp.sync_revision == 2
        assert updated_exp.verification_status == "verified"
        assert updated_exp.hindsight_sync_status == "failed"

        # Fast-forward job schedule to simulate backoff elapsed when Hindsight recovers
        for job in db.scalars(select(HindsightSyncJob)).all():
            job.next_retry_at = datetime.now(timezone.utc) - timedelta(seconds=1)
            db.add(job)
        db.commit()

    # 3. Hindsight recovers -> worker drains and syncs rev=2 verified state
    fake_client.fail_create_bank = None
    fake_client.fail_retain = None
    worker = HindsightSyncWorker(
        session_factory=SessionLocal,
        hindsight_service=hindsight_service,
        settings=settings,
    )
    assert asyncio.run(worker.run_once()) == 1

    final_exp = client.get(f"/api/experiences/{exp_id}", headers=headers).json()
    assert final_exp["hindsight_sync_status"] == "synced"
    assert final_exp["sync_revision"] == 2
    doc_id = build_experience_document_id(exp_id)
    assert "Verified in staging" in fake_client.stored_documents[(proj["hindsight_bank_id"], doc_id)]["content"]


def test_worker_restart_expired_lease_recovery_and_atomic_duplicate_claim_prevention(
    tmp_path: Path,
) -> None:
    """Expired-lease processing jobs recover after restart and two workers cannot double-claim one job."""
    client, SessionLocal, _, fake_client, hindsight_service, settings = _setup_test_env(
        tmp_path, lease_seconds=30.0
    )
    headers, owner_id = _register_and_auth(client, "lease@devrecall.dev", "Lease User")
    proj = _create_project(client, headers, "LeaseProj")

    fake_client.fail_retain = _DummyHttpError(503, "503 transient")
    resp = client.post(
        "/api/experiences",
        headers=headers,
        json={
            "project_id": proj["id"],
            "title": "Lease Recovery Test",
            "experience_type": "implementation",
            "description": "Simulates worker crash mid-lease",
            "technologies": ["Python"],
            "verification_status": "verified",
        },
    )
    assert resp.status_code == 201
    exp_id = resp.json()["id"]

    # Simulate crashed worker holding an expired lease on `processing` job.
    with SessionLocal() as db:
        job = db.scalar(
            select(HindsightSyncJob).where(HindsightSyncJob.experience_id == exp_id)
        )
        assert job is not None
        job.status = "processing"
        job.locked_by = "crashed-worker-pid-99"
        job.locked_until = datetime.now(timezone.utc) - timedelta(seconds=5)
        db.add(job)
        db.commit()

    coord_a = HindsightSyncCoordinator(
        hindsight_service=hindsight_service, settings=settings, worker_id="worker-a"
    )
    coord_b = HindsightSyncCoordinator(
        hindsight_service=hindsight_service, settings=settings, worker_id="worker-b"
    )

    with SessionLocal() as db_a, SessionLocal() as db_b:
        claimed_a = coord_a.claim_next_due_job(db_a)
        claimed_b = coord_b.claim_next_due_job(db_b)
        assert claimed_a is not None
        assert claimed_a.locked_by == "worker-a"
        assert claimed_b is None

        fake_client.fail_retain = None
        asyncio.run(coord_a.execute_claimed_job(db_a, claimed_a))

    assert client.get(f"/api/experiences/{exp_id}", headers=headers).json()["hindsight_sync_status"] == "synced"

    # Verify fresh worker restart recovers any pending job queued after shutdown.
    with SessionLocal() as db:
        exp = db.get(EngineeringExperience, exp_id)
        proj_obj = db.get(Project, proj["id"])
        assert exp is not None and proj_obj is not None
        exp.summary = "Edited before worker restart"
        exp.sync_revision += 1
        exp.hindsight_sync_status = "pending"
        coord_a.enqueue_retain(db, exp, proj_obj, owner_id, reset_to_pending=True)
        db.commit()

    restarted_worker = HindsightSyncWorker(
        session_factory=SessionLocal,
        hindsight_service=hindsight_service,
        settings=settings,
        worker_id="worker-restarted",
    )
    assert asyncio.run(restarted_worker.run_once()) == 1
    doc_id = build_experience_document_id(exp_id)
    assert "Edited before worker restart" in fake_client.stored_documents[(proj["hindsight_bank_id"], doc_id)]["content"]


def test_project_deletion_with_pending_cleanup_and_user_isolation(tmp_path: Path) -> None:
    """Project deletion cancels child jobs, queues bank deletion during outage, and isolates dashboard sync stats."""
    client, SessionLocal, _, fake_client, hindsight_service, settings = _setup_test_env(tmp_path)
    headers_a, user_a_id = _register_and_auth(client, "ownera@devrecall.dev", "Owner A")
    headers_b, _ = _register_and_auth(client, "ownerb@devrecall.dev", "Owner B")

    proj_a = _create_project(client, headers_a, "Owner A Project")
    proj_b = _create_project(client, headers_b, "Owner B Project")

    # Owner A creates a synced experience then puts a pending update job on it.
    exp_a = client.post(
        "/api/experiences",
        headers=headers_a,
        json={
            "project_id": proj_a["id"],
            "title": "Owner A Secret Memory",
            "experience_type": "bug",
            "description": "Private secret architecture note",
            "technologies": ["SQLite"],
            "verification_status": "verified",
        },
    ).json()

    # Owner B creates a failed experience to verify dashboard isolation.
    fake_client.fail_retain = _DummyHttpError(503, "503 outage for B")
    client.post(
        "/api/experiences",
        headers=headers_b,
        json={
            "project_id": proj_b["id"],
            "title": "Owner B Failed Memory",
            "experience_type": "bug",
            "description": "Should not count for Owner A",
            "technologies": ["SQLite"],
            "verification_status": "unverified",
        },
    )
    fake_client.fail_retain = None

    dash_a = client.get("/api/dashboard", headers=headers_a).json()
    assert dash_a["memory_sync"]["synced_count"] == 1
    assert dash_a["memory_sync"]["failed_count"] == 0
    assert dash_a["memory_sync"]["pending_cleanup_count"] == 0
    assert dash_a["memory_sync"]["last_synced_at"] is not None

    dash_b = client.get("/api/dashboard", headers=headers_b).json()
    assert dash_b["memory_sync"]["failed_count"] == 1
    assert dash_b["memory_sync"]["synced_count"] == 0

    # Queue another pending retain on Owner A's experience, then delete Owner A's project while delete_bank fails.
    fake_client.fail_retain = _DummyHttpError(503, "503")
    client.patch(
        f"/api/experiences/{exp_a['id']}",
        headers=headers_a,
        json={"description": "Pending edit right before project deletion"},
    )
    fake_client.fail_retain = None
    fake_client.fail_delete_bank = _DummyHttpError(503, "503 bank delete failed")

    del_proj_resp = client.delete(f"/api/projects/{proj_a['id']}", headers=headers_a)
    assert del_proj_resp.status_code == 204
    assert proj_a["hindsight_bank_id"] in fake_client.banks  # bank still exists until retry succeeds

    # Owner A's dashboard shows 1 pending cleanup job (the project bank delete), still isolated from B.
    dash_a_after_del = client.get("/api/dashboard", headers=headers_a).json()
    assert dash_a_after_del["memory_sync"]["pending_cleanup_count"] == 1
    assert dash_b == client.get("/api/dashboard", headers=headers_b).json()

    with SessionLocal() as db:
        retain_job = db.scalar(
            select(HindsightSyncJob).where(
                HindsightSyncJob.experience_id == exp_a["id"],
                HindsightSyncJob.operation_type == "retain_experience",
            )
        )
        bank_job = db.scalar(
            select(HindsightSyncJob).where(
                HindsightSyncJob.bank_id == proj_a["hindsight_bank_id"],
                HindsightSyncJob.operation_type == "delete_project_bank",
            )
        )
        assert retain_job is not None and retain_job.status == "cancelled"
        assert bank_job is not None and bank_job.status == "pending"
        assert bank_job.owner_id == user_a_id
        bank_job.next_retry_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        db.add(bank_job)
        db.commit()

    # Also verify manual sync-pending endpoint drains pending cleanup jobs safely without inflating experience counts!
    fake_client.fail_delete_bank = None
    batch_sync = client.post("/api/experiences/sync-pending", headers=headers_a)
    assert batch_sync.status_code == 200
    assert batch_sync.json()["attempted"] == 0
    assert proj_a["hindsight_bank_id"] not in fake_client.banks

    dash_a_final = client.get("/api/dashboard", headers=headers_a).json()
    assert dash_a_final["memory_sync"]["pending_cleanup_count"] == 0


def test_hindsight_delete_404_classification(tmp_path: Path) -> None:
    """Service-level 404 classification returns already_missing=True for delete and permanent failure for retain."""
    db_path = tmp_path / "classify.db"
    settings = _make_settings(db_path)

    async def _run() -> None:
        fake = ControlledFakeHindsightClient()
        svc = HindsightService(settings=settings, client_factory=lambda _s: fake)
        fake.fail_delete_document = _DummyHttpError(404, "404 Not Found")
        del_res = await svc.delete_experience_memory("exp-missing", "bank-1")
        assert isinstance(del_res, SyncOperationResult)
        assert del_res.success is True
        assert del_res.already_missing is True

        fake.fail_delete_bank = _DummyHttpError(404, "404 Bank Not Found")
        bank_res = await svc.delete_project_bank("bank-missing")
        assert bank_res.success is True
        assert bank_res.already_missing is True

        # Timeout classifies as retryable transient failure
        fake.fail_delete_bank = httpx.ReadTimeout("timed out")
        timeout_res = await svc.delete_project_bank("bank-timeout")
        assert timeout_res.success is False
        assert timeout_res.retryable is True
        assert timeout_res.error_category == "transient_network"

    asyncio.run(_run())
