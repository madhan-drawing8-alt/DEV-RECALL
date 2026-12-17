"""Mocked integration tests for Hindsight-enabled project, experience, search, and health routes."""

from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_hindsight_service
from app.core.config import Settings
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.services.hindsight import HindsightService


class FakeDocumentsApi:
    def __init__(self) -> None:
        self.deleted: list[tuple[str, str]] = []
        self.fail_error: Exception | None = None

    async def delete_document(self, *, bank_id: str, document_id: str):
        if self.fail_error is not None:
            raise self.fail_error
        self.deleted.append((bank_id, document_id))
        return SimpleNamespace(
            success=True,
            message="deleted",
            document_id=document_id,
            memory_units_deleted=1,
        )


class FakeMonitoringApi:
    def __init__(self) -> None:
        self.readiness: dict = {"status": "healthy", "database": "connected"}

    async def get_readiness(self):
        return self.readiness


class FakeHindsightClient:
    def __init__(self) -> None:
        self.documents = FakeDocumentsApi()
        self.monitoring = FakeMonitoringApi()
        self.created_banks: list[str] = []
        self.deleted_banks: list[str] = []
        self.retained: list[dict] = []
        self.recall_calls: list[dict] = []
        self.recall_results_by_bank: dict[str, list] = {}
        self.version_error: Exception | None = None
        self.bank_error: Exception | None = None
        self.retain_error: Exception | None = None
        self.recall_error: Exception | None = None

    async def aget_version(self):
        if self.version_error is not None:
            raise self.version_error
        return SimpleNamespace(api_version="1.3.0")

    async def acreate_bank(self, **kwargs):
        if self.bank_error is not None:
            raise self.bank_error
        self.created_banks.append(kwargs["bank_id"])
        return SimpleNamespace(bank_id=kwargs["bank_id"])

    async def adelete_bank(self, bank_id: str):
        self.deleted_banks.append(bank_id)
        return SimpleNamespace(success=True)

    async def aretain(self, **kwargs):
        if self.retain_error is not None:
            raise self.retain_error
        self.retained.append(kwargs)
        return SimpleNamespace(
            success=True,
            bank_id=kwargs["bank_id"],
            items_count=1,
        )

    async def arecall(self, **kwargs):
        if self.recall_error is not None:
            raise self.recall_error
        self.recall_calls.append(kwargs)
        return SimpleNamespace(
            results=self.recall_results_by_bank.get(kwargs["bank_id"], [])
        )

    async def aclose(self) -> None:
        return None


def _build_test_client(
    tmp_path: Path,
    fake_client: FakeHindsightClient,
    *,
    hindsight_enabled: bool = True,
) -> tuple[TestClient, object]:
    db_file = tmp_path / "test_hindsight_routes.db"
    test_engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(test_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    TestingSessionLocal = sessionmaker(
        bind=test_engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    Base.metadata.create_all(bind=test_engine)
    run_migrations(test_engine)

    app = create_app()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    service = HindsightService(
        settings=Settings(
            _env_file=None,
            hindsight_enabled=hindsight_enabled,
            hindsight_base_url="https://api.hindsight.vectorize.io",
            hindsight_api_key="test-key",
        ),
        client_factory=lambda _: fake_client,
    )

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_hindsight_service] = lambda: service

    return TestClient(app), test_engine


def _register(client: TestClient, email: str, username: str) -> tuple[str, str]:
    resp = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "username": username,
            "password": "StrongPassword123!",
        },
    )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return data["access_token"], data["user"]["id"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_health_reports_connected_disabled_and_unreachable_without_failing(
    tmp_path: Path,
) -> None:
    fake = FakeHindsightClient()
    client, engine = _build_test_client(tmp_path, fake, hindsight_enabled=True)
    with client:
        ok_resp = client.get("/api/health")
        assert ok_resp.status_code == 200
        assert ok_resp.json()["status"] == "ok"
        assert ok_resp.json()["hindsight"] == "connected"
        assert ok_resp.json()["hindsight_version"] == "1.3.0"

        fake.version_error = ConnectionError("cloud unreachable")
        down_resp = client.get("/api/health")
        assert down_resp.status_code == 200
        assert down_resp.json()["status"] == "ok"
        assert down_resp.json()["database"] == "connected"
        assert down_resp.json()["hindsight"] == "unreachable"
    engine.dispose()

    sub_dir = tmp_path / "sub"
    sub_dir.mkdir()
    disabled_client, disabled_engine = _build_test_client(
        sub_dir, FakeHindsightClient(), hindsight_enabled=False
    )
    with disabled_client:
        dis_resp = disabled_client.get("/api/health")
        assert dis_resp.status_code == 200
        assert dis_resp.json()["status"] == "ok"
        assert dis_resp.json()["hindsight"] == "disabled"
    disabled_engine.dispose()


def test_project_experience_sync_upsert_delete_and_recall_hydration(
    tmp_path: Path,
) -> None:
    fake = FakeHindsightClient()
    client, engine = _build_test_client(tmp_path, fake, hindsight_enabled=True)

    with client:
        token_a, user_a = _register(client, "alice@devrecall.local", "alice")
        token_b, user_b = _register(client, "bob@devrecall.local", "bob")

        # Create project -> assigns isolated bank ID & provisions Hindsight bank
        proj_resp = client.post(
            "/api/projects",
            json={"name": "Memory Core", "description": "Core platform"},
            headers=_headers(token_a),
        )
        assert proj_resp.status_code == 201
        proj = proj_resp.json()
        expected_bank = f"devrecall-u-{user_a}-p-{proj['id']}"
        assert proj["hindsight_bank_id"] == expected_bank
        assert expected_bank in fake.created_banks

        # Retry bank sync endpoint safely
        bank_sync = client.post(
            f"/api/projects/{proj['id']}/sync-bank",
            headers=_headers(token_a),
        )
        assert bank_sync.status_code == 200
        assert fake.created_banks.count(expected_bank) == 2

        # Cross-user cannot trigger bank sync on Alice's project
        assert (
            client.post(
                f"/api/projects/{proj['id']}/sync-bank",
                headers=_headers(token_b),
            ).status_code
            == 404
        )

        # Create experience -> saves to SQLite and retains to Hindsight
        exp_resp = client.post(
            "/api/experiences",
            json={
                "project_id": proj["id"],
                "title": "PostgreSQL connection pool exhaustion",
                "experience_type": "bug",
                "description": "Pool saturated under bursty async workers.",
                "problem_context": "Unbounded tasks held sessions open.",
                "implementation_details": "Capped pool concurrency and added timeouts.",
                "technologies": ["PostgreSQL", "FastAPI"],
                "verification_status": "verified",
            },
            headers=_headers(token_a),
        )
        assert exp_resp.status_code == 201
        exp = exp_resp.json()
        assert exp["hindsight_sync_status"] == "synced"
        assert exp["hindsight_memory_id"] == f"exp-{exp['id']}"
        assert exp["hindsight_synced_at"] is not None
        assert exp["hindsight_sync_error"] is None
        assert fake.retained[-1]["document_id"] == f"exp-{exp['id']}"
        assert fake.retained[-1]["update_mode"] == "replace"

        # Update experience -> upserts same deterministic document ID
        patch_resp = client.patch(
            f"/api/experiences/{exp['id']}",
            json={"resolution": "Confirmed zero timeouts in load test."},
            headers=_headers(token_a),
        )
        assert patch_resp.status_code == 200
        assert patch_resp.json()["hindsight_sync_status"] == "synced"
        assert len(fake.retained) == 2
        assert fake.retained[-1]["document_id"] == f"exp-{exp['id']}"
        assert "Confirmed zero timeouts in load test." in fake.retained[-1]["content"]

        # Create second project for Bob and verify recall hydration enforces ownership
        proj_b = client.post(
            "/api/projects",
            json={"name": "Bob App"},
            headers=_headers(token_b),
        ).json()
        exp_b = client.post(
            "/api/experiences",
            json={
                "project_id": proj_b["id"],
                "title": "Bob private memory",
                "experience_type": "decision",
                "description": "Private decision",
            },
            headers=_headers(token_b),
        ).json()

        # Simulate Hindsight returning both Alice's record and an unauthorized record ID
        fake.recall_results_by_bank[expected_bank] = [
            SimpleNamespace(
                id="mem-alice",
                text="Pool saturated under bursty async workers.",
                type="world",
                document_id=f"exp-{exp['id']}",
                metadata={"experience_id": exp["id"]},
                tags=[f"user:{user_a}", f"project:{proj['id']}"],
                scores=SimpleNamespace(combined=0.94),
            ),
            SimpleNamespace(
                id="mem-leak-attempt",
                text="Should be blocked by SQLite hydration gate",
                type="world",
                document_id=f"exp-{exp_b['id']}",
                metadata={"experience_id": exp_b["id"]},
                tags=[f"user:{user_b}"],
                scores=SimpleNamespace(combined=0.99),
            ),
        ]

        recall_resp = client.get(
            "/api/search/recall?q=async+pool",
            headers=_headers(token_a),
        )
        assert recall_resp.status_code == 200
        recall_data = recall_resp.json()
        assert recall_data["hindsight_status"] == "ok"
        assert recall_data["total"] == 1
        assert recall_data["items"][0]["experience"]["id"] == exp["id"]
        assert recall_data["items"][0]["score"] == 0.94
        assert fake.recall_calls[-1]["tags"] == [f"user:{user_a}"]
        assert fake.recall_calls[-1]["tags_match"] == "all_strict"

        # Bob cannot query Alice's project_id on recall
        assert (
            client.get(
                f"/api/search/recall?q=async&project_id={proj['id']}",
                headers=_headers(token_b),
            ).status_code
            == 404
        )

        # Delete experience -> deletes SQLite row and removes Hindsight document
        del_exp = client.delete(
            f"/api/experiences/{exp['id']}",
            headers=_headers(token_a),
        )
        assert del_exp.status_code == 204
        assert (expected_bank, f"exp-{exp['id']}") in fake.documents.deleted

        # Delete project -> deletes SQLite row and Hindsight bank
        del_proj = client.delete(
            f"/api/projects/{proj['id']}",
            headers=_headers(token_a),
        )
        assert del_proj.status_code == 204
        assert expected_bank in fake.deleted_banks

    engine.dispose()


def test_sqlite_crud_and_retry_resilience_during_hindsight_outage(
    tmp_path: Path,
) -> None:
    fake = FakeHindsightClient()
    fake.version_error = ConnectionError("Hindsight Cloud outage")
    fake.bank_error = ConnectionError("Hindsight Cloud outage")
    fake.retain_error = ConnectionError("Hindsight Cloud outage")
    fake.recall_error = ConnectionError("Hindsight Cloud outage")
    fake.documents.fail_error = ConnectionError("Hindsight Cloud outage")

    client, engine = _build_test_client(tmp_path, fake, hindsight_enabled=True)

    with client:
        token, user_id = _register(client, "resilient@devrecall.local", "resilient")

        # Project creation succeeds in SQLite even while Hindsight is down
        proj = client.post(
            "/api/projects",
            json={"name": "Offline Resilient"},
            headers=_headers(token),
        )
        assert proj.status_code == 201
        proj_id = proj.json()["id"]

        # Experience creation succeeds in SQLite and explicitly marks sync failed
        exp_resp = client.post(
            "/api/experiences",
            json={
                "project_id": proj_id,
                "title": "Circuit breaker fallback",
                "experience_type": "solution",
                "description": "Preserve SQLite writes during Hindsight downtime.",
                "technologies": ["SQLite"],
            },
            headers=_headers(token),
        )
        assert exp_resp.status_code == 201
        exp = exp_resp.json()
        assert exp["hindsight_sync_status"] == "failed"
        assert exp["hindsight_sync_error"] is not None
        assert exp["hindsight_synced_at"] is None

        # SQLite keyword search still works normally during outage
        kw_search = client.get("/api/search?q=Circuit", headers=_headers(token))
        assert kw_search.status_code == 200
        assert kw_search.json()["total"] == 1

        # Semantic recall reports unavailable cleanly (both scoped and All Projects)
        recall_down = client.get(
            f"/api/search/recall?q=Circuit&project_id={proj_id}",
            headers=_headers(token),
        )
        assert recall_down.status_code == 200
        assert recall_down.json()["hindsight_status"] == "unavailable"
        assert recall_down.json()["total"] == 0
        assert recall_down.json()["items"] == []

        recall_all_down = client.get(
            "/api/search/recall?q=Circuit",
            headers=_headers(token),
        )
        assert recall_all_down.status_code == 200
        assert recall_all_down.json()["hindsight_status"] == "unavailable"
        assert recall_all_down.json()["total"] == 0

        # Cross-user cannot retry sync on another user's experience
        token_other, _ = _register(client, "other@devrecall.local", "other_user")
        assert (
            client.post(
                f"/api/experiences/{exp['id']}/sync",
                headers=_headers(token_other),
            ).status_code
            == 404
        )

        # Restore Hindsight availability and retry via batch /sync-pending
        fake.version_error = None
        fake.bank_error = None
        fake.retain_error = None
        fake.recall_error = None
        fake.documents.fail_error = None

        batch_resp = client.post(
            "/api/experiences/sync-pending",
            headers=_headers(token),
        )
        assert batch_resp.status_code == 200
        batch_data = batch_resp.json()
        assert batch_data["attempted"] == 1
        assert batch_data["synced"] == 1
        assert batch_data["failed"] == 0
        assert batch_data["items"][0]["hindsight_sync_status"] == "synced"
        assert batch_data["items"][0]["hindsight_memory_id"] == f"exp-{exp['id']}"

        # Also verify single-item retry endpoint works idempotently
        single_sync = client.post(
            f"/api/experiences/{exp['id']}/sync",
            headers=_headers(token),
        )
        assert single_sync.status_code == 200
        assert single_sync.json()["hindsight_sync_status"] == "synced"
        assert (
            f"devrecall-u-{user_id}-p-{proj_id}"
            == single_sync.json()["hindsight_memory_id"]
            or single_sync.json()["hindsight_memory_id"] == f"exp-{exp['id']}"
        )

    engine.dispose()
