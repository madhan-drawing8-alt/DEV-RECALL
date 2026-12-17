"""Unit tests for Hindsight configuration, migrations, and async service layer."""

import asyncio
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine, inspect, text

from app.core.config import Settings
from app.db.base import Base
from app.db.migrations import run_migrations
from app.models.experience import EngineeringExperience
from app.models.project import Project
from app.services.hindsight import (
    HindsightService,
    apply_sync_result,
    build_experience_document_id,
    build_project_bank_id,
    extract_experience_id,
    format_experience_content,
    resolve_project_bank_id,
)


class FakeDocumentsApi:
    def __init__(self) -> None:
        self.deleted: list[tuple[str, str]] = []
        self.error: Exception | None = None
        self.return_success = True

    async def delete_document(self, *, bank_id: str, document_id: str):
        if self.error is not None:
            raise self.error
        self.deleted.append((bank_id, document_id))
        return SimpleNamespace(
            success=self.return_success,
            message="deleted" if self.return_success else "not found",
            document_id=document_id,
            memory_units_deleted=1 if self.return_success else 0,
        )


class FakeMonitoringApi:
    def __init__(self) -> None:
        self.readiness: dict | Exception = {
            "status": "healthy",
            "database": "connected",
        }

    async def get_readiness(self):
        if isinstance(self.readiness, Exception):
            raise self.readiness
        return self.readiness


class FakeHindsightClient:
    def __init__(self) -> None:
        self.documents = FakeDocumentsApi()
        self.monitoring = FakeMonitoringApi()
        self.created_banks: list[dict] = []
        self.deleted_banks: list[str] = []
        self.retained_calls: list[dict] = []
        self.recall_calls: list[dict] = []
        self.recall_map: dict[str, list | Exception] = {}
        self.version_result: object = SimpleNamespace(api_version="1.3.0")
        self.retain_error: Exception | None = None
        self.retain_success = True
        self.closed = False

    async def aget_version(self):
        if isinstance(self.version_result, Exception):
            raise self.version_result
        return self.version_result

    async def acreate_bank(self, **kwargs):
        self.created_banks.append(kwargs)
        return SimpleNamespace(bank_id=kwargs["bank_id"])

    async def adelete_bank(self, bank_id: str):
        self.deleted_banks.append(bank_id)
        return SimpleNamespace(success=True)

    async def aretain(self, **kwargs):
        if self.retain_error is not None:
            raise self.retain_error
        self.retained_calls.append(kwargs)
        return SimpleNamespace(
            success=self.retain_success,
            bank_id=kwargs["bank_id"],
            items_count=1,
        )

    async def arecall(self, **kwargs):
        self.recall_calls.append(kwargs)
        outcome = self.recall_map.get(kwargs["bank_id"], [])
        if isinstance(outcome, Exception):
            raise outcome
        return SimpleNamespace(results=outcome)

    async def aclose(self) -> None:
        self.closed = True


def _make_settings(**overrides) -> Settings:
    base = {
        "_env_file": None,
        "hindsight_enabled": True,
        "hindsight_base_url": "https://api.hindsight.vectorize.io",
        "hindsight_api_key": "fake-secret-token-value",
        "hindsight_recall_budget": "low",
        "hindsight_timeout_seconds": 10.0,
    }
    base.update(overrides)
    return Settings(**base)


def _sample_project(owner_id: str = "user-1", project_id: str = "proj-1") -> Project:
    return Project(
        id=project_id,
        name="Core API",
        slug="core-api",
        description="Backend REST platform",
        technologies=["Python", "FastAPI"],
        owner_id=owner_id,
    )


def _sample_experience(
    project_id: str = "proj-1",
    owner_id: str = "user-1",
    exp_id: str = "exp-123",
) -> EngineeringExperience:
    now = datetime.now(timezone.utc)
    return EngineeringExperience(
        id=exp_id,
        project_id=project_id,
        author_id=owner_id,
        title="Use PBKDF2-SHA256 for password hashing",
        category="decision",
        summary="Avoid native DLL issues under Windows App Control.",
        problem_context="Unsigned native wheels were blocked.",
        implementation_details="Use stdlib hashlib.pbkdf2_hmac with 600k iterations.",
        resolution="Verified in pytest auth suite.",
        verification_status="verified",
        tags=["Python", "Security"],
        source_ref="backend/app/core/security.py",
        created_at=now,
        updated_at=now,
    )


def test_hindsight_settings_validation_and_secret_masking() -> None:
    cfg = _make_settings(
        hindsight_base_url="https://api.hindsight.vectorize.io/",
        hindsight_recall_budget="MID",
    )
    assert cfg.hindsight_base_url == "https://api.hindsight.vectorize.io"
    assert cfg.hindsight_recall_budget == "mid"
    assert "fake-secret-token-value" not in repr(cfg)

    blank_key_cfg = _make_settings(hindsight_api_key="   ")
    assert blank_key_cfg.hindsight_api_key is None

    with pytest.raises(ValidationError):
        _make_settings(hindsight_base_url="ftp://invalid-host")

    with pytest.raises(ValidationError):
        _make_settings(hindsight_recall_budget="ultra")

    with pytest.raises(ValidationError):
        _make_settings(hindsight_timeout_seconds=0)


def test_bank_and_document_isolation_helpers() -> None:
    bank_id = build_project_bank_id("user-a", "proj-9")
    assert bank_id == "devrecall-u-user-a-p-proj-9"

    doc_id = build_experience_document_id("exp-uuid-1")
    assert doc_id == "exp-exp-uuid-1"
    assert extract_experience_id(doc_id) == "exp-uuid-1"

    proj = _sample_project(owner_id="user-a", project_id="proj-9")
    assert resolve_project_bank_id(proj, "user-a") == bank_id

    with pytest.raises(PermissionError):
        resolve_project_bank_id(proj, "user-b")


def test_disabled_service_never_initializes_client_or_reports_synced() -> None:
    called = False

    def factory(_: Settings):
        nonlocal called
        called = True
        return FakeHindsightClient()

    service = HindsightService(
        settings=_make_settings(hindsight_enabled=False),
        client_factory=factory,
    )
    project = _sample_project()
    exp = _sample_experience()

    health = asyncio.run(service.check_health())
    assert health.enabled is False
    assert health.status == "disabled"

    result = asyncio.run(service.retain_experience(exp, project, "user-1"))
    assert result.success is False
    assert result.disabled is True
    assert called is False

    apply_sync_result(exp, project, result)
    assert exp.hindsight_sync_status == "pending"
    assert exp.hindsight_synced_at is None


def test_retain_upsert_delete_and_lifecycle_cleanup() -> None:
    fake_client = FakeHindsightClient()
    service = HindsightService(
        settings=_make_settings(),
        client_factory=lambda _: fake_client,
    )
    project = _sample_project()
    exp = _sample_experience()

    async def scenario():
        health = await service.check_health()
        assert health.status == "connected"
        assert health.api_version == "1.3.0"

        bank_res = await service.ensure_project_bank(project, "user-1")
        assert bank_res.success is True
        assert fake_client.created_banks[0]["bank_id"] == "devrecall-u-user-1-p-proj-1"

        retain_res = await service.retain_experience(exp, project, "user-1")
        assert retain_res.success is True
        assert retain_res.document_id == "exp-exp-123"
        apply_sync_result(exp, project, retain_res)

        assert project.hindsight_bank_id == "devrecall-u-user-1-p-proj-1"
        assert exp.hindsight_memory_id == "exp-exp-123"
        assert exp.hindsight_sync_status == "synced"
        assert exp.hindsight_sync_error is None
        assert exp.hindsight_synced_at is not None

        retained = fake_client.retained_calls[0]
        assert retained["update_mode"] == "replace"
        assert retained["document_id"] == "exp-exp-123"
        assert "user:user-1" in retained["tags"]
        assert "project:proj-1" in retained["tags"]
        assert "type:decision" in retained["tags"]
        assert retained["metadata"]["owner_id"] == "user-1"
        assert "Approach / Implementation Details:" in format_experience_content(
            exp, project
        )

        del_doc = await service.delete_experience_memory(
            exp.id, project.hindsight_bank_id
        )
        assert del_doc.success is True
        assert fake_client.documents.deleted == [
            ("devrecall-u-user-1-p-proj-1", "exp-exp-123")
        ]

        del_bank = await service.delete_project_bank(project.hindsight_bank_id)
        assert del_bank.success is True
        assert fake_client.deleted_banks == ["devrecall-u-user-1-p-proj-1"]

        await service.aclose()
        assert fake_client.closed is True

    asyncio.run(scenario())


def test_outage_handling_records_failure_and_redacts_secrets() -> None:
    fake_client = FakeHindsightClient()
    fake_client.version_result = RuntimeError(
        "Failed request with Authorization: Bearer fake-secret-token-value"
    )
    fake_client.retain_error = ConnectionError(
        "Cannot connect using key fake-secret-token-value"
    )

    service = HindsightService(
        settings=_make_settings(),
        client_factory=lambda _: fake_client,
    )
    project = _sample_project()
    exp = _sample_experience()

    health = asyncio.run(service.check_health())
    assert health.status == "unreachable"
    assert health.error is not None
    assert "fake-secret-token-value" not in health.error

    res = asyncio.run(service.retain_experience(exp, project, "user-1"))
    assert res.success is False
    assert res.error is not None
    assert "fake-secret-token-value" not in res.error

    apply_sync_result(exp, project, res)
    assert exp.hindsight_sync_status == "failed"
    assert exp.hindsight_sync_error is not None
    assert exp.hindsight_synced_at is None


def test_recall_applies_user_isolation_and_handles_bank_failures() -> None:
    fake_client = FakeHindsightClient()
    fake_client.recall_map = {
        "devrecall-u-user-1-p-proj-1": [
            SimpleNamespace(
                id="mem-1",
                text="Use PBKDF2-SHA256",
                type="world",
                context="decision",
                document_id="exp-exp-123",
                metadata={"experience_id": "exp-123"},
                tags=["user:user-1", "project:proj-1"],
                scores=SimpleNamespace(combined=0.91),
            )
        ],
        "devrecall-u-user-1-p-proj-2": RuntimeError("temporary timeout"),
    }

    service = HindsightService(
        settings=_make_settings(),
        client_factory=lambda _: fake_client,
    )

    res = asyncio.run(
        service.recall_memories(
            owner_id="user-1",
            bank_ids=[
                "devrecall-u-user-1-p-proj-1",
                "devrecall-u-user-1-p-proj-2",
            ],
            query="password hashing",
            experience_type="decision",
        )
    )
    assert res.success is True
    assert len(res.items) == 1
    assert res.items[0].experience_id == "exp-123"
    assert res.items[0].score == 0.91
    assert res.error is not None  # Partial failure surfaced rather than hidden

    for call in fake_client.recall_calls:
        assert call["tags"] == ["user:user-1", "type:decision"]
        assert call["tags_match"] == "all_strict"

    # When every bank fails, recall_memories reports failure cleanly.
    fake_client.recall_map = {
        "devrecall-u-user-1-p-proj-1": RuntimeError("503 unavailable"),
    }
    all_failed = asyncio.run(
        service.recall_memories(
            owner_id="user-1",
            bank_ids=["devrecall-u-user-1-p-proj-1"],
            query="password hashing",
        )
    )
    assert all_failed.success is False
    assert all_failed.items == []


def test_additive_sync_migrations_preserve_existing_experiences(
    tmp_path: Path,
) -> None:
    db_file = tmp_path / "phase2_existing.db"
    engine = create_engine(f"sqlite:///{db_file}", future=True)

    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE users (
                    id VARCHAR(36) PRIMARY KEY,
                    email VARCHAR(255) NOT NULL UNIQUE,
                    username VARCHAR(100) NOT NULL UNIQUE,
                    full_name VARCHAR(255),
                    role VARCHAR(50) NOT NULL,
                    avatar_url VARCHAR(500),
                    is_active BOOLEAN NOT NULL,
                    external_identity_id VARCHAR(255),
                    password_hash VARCHAR(255),
                    created_at DATETIME NOT NULL,
                    updated_at DATETIME NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                """
                CREATE TABLE projects (
                    id VARCHAR(36) PRIMARY KEY,
                    name VARCHAR(150) NOT NULL,
                    slug VARCHAR(150) NOT NULL UNIQUE,
                    description TEXT,
                    repository_url VARCHAR(500),
                    default_branch VARCHAR(100),
                    status VARCHAR(50) NOT NULL,
                    technologies JSON,
                    hindsight_bank_id VARCHAR(255),
                    metadata_json JSON,
                    owner_id VARCHAR(36),
                    created_at DATETIME NOT NULL,
                    updated_at DATETIME NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                """
                CREATE TABLE engineering_experiences (
                    id VARCHAR(36) PRIMARY KEY,
                    project_id VARCHAR(36) NOT NULL,
                    author_id VARCHAR(36),
                    title VARCHAR(255) NOT NULL,
                    category VARCHAR(50) NOT NULL,
                    summary TEXT NOT NULL,
                    problem_context TEXT,
                    implementation_details TEXT,
                    resolution TEXT,
                    verification_status VARCHAR(50) NOT NULL,
                    tags JSON,
                    source_type VARCHAR(50) NOT NULL,
                    source_ref VARCHAR(255),
                    hindsight_memory_id VARCHAR(255),
                    hindsight_synced_at DATETIME,
                    metadata_json JSON,
                    created_at DATETIME NOT NULL,
                    updated_at DATETIME NOT NULL
                )
                """
            )
        )
        conn.execute(
            text(
                "INSERT INTO users (id, email, username, role, is_active, created_at, updated_at) "
                "VALUES ('u1', 'u@example.com', 'u1', 'developer', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO projects (id, name, slug, status, owner_id, created_at, updated_at) "
                "VALUES ('p1', 'Proj', 'proj', 'active', 'u1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO engineering_experiences (id, project_id, author_id, title, category, summary, verification_status, source_type, created_at, updated_at) "
                "VALUES ('e1', 'p1', 'u1', 'Existing memory', 'decision', 'Keep data safe', 'verified', 'manual', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')"
            )
        )

    Base.metadata.create_all(bind=engine)
    run_migrations(engine)
    run_migrations(engine)  # Idempotent second run

    cols = {
        c["name"]
        for c in inspect(engine).get_columns("engineering_experiences")
    }
    assert "hindsight_sync_status" in cols
    assert "hindsight_sync_error" in cols

    with engine.connect() as conn:
        row = conn.execute(
            text(
                "SELECT title, hindsight_sync_status, hindsight_sync_error "
                "FROM engineering_experiences WHERE id = 'e1'"
            )
        ).one()
        assert row == ("Existing memory", "pending", None)

    engine.dispose()
