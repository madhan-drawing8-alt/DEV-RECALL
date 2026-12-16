"""Tests for health check, system overview, SQLite schema, CORS, and error handling."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.db.session import get_db
from app.main import create_app
from app.models import EngineeringExperience, Project, User


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    """Provide a FastAPI TestClient wired to an isolated temporary SQLite database."""
    db_file = tmp_path / "test_devrecall.db"
    test_engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    TestingSessionLocal = sessionmaker(
        bind=test_engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    Base.metadata.create_all(bind=test_engine)

    app = create_app()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.state.test_engine = test_engine

    with TestClient(app) as test_client:
        yield test_client

    test_engine.dispose()


def test_health_endpoint(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "DEVRECALL API"
    assert payload["database"] == "connected"
    assert "timestamp" in payload


def test_system_overview_endpoint(client: TestClient) -> None:
    response = client.get("/api/system/overview")
    assert response.status_code == 200
    payload = response.json()
    assert payload["phase"] == "Phase 1: Foundation"
    assert payload["database_dialect"] == "sqlite"
    assert payload["counts"] == {
        "users": 0,
        "projects": 0,
        "engineering_experiences": 0,
    }


def test_database_schema_tables_and_relationships(client: TestClient) -> None:
    inspector = inspect(client.app.state.test_engine)
    tables = set(inspector.get_table_names())
    assert {"users", "projects", "engineering_experiences"}.issubset(tables)

    # Verify ORM models can persist linked User -> Project -> EngineeringExperience records.
    override = client.app.dependency_overrides[get_db]
    db = next(override())
    try:
        user = User(
            email="engineer@devrecall.local",
            username="dev_lead",
            full_name="Test Engineer",
        )
        db.add(user)
        db.flush()

        project = Project(
            name="Core Platform",
            slug="core-platform",
            owner_id=user.id,
        )
        db.add(project)
        db.flush()

        experience = EngineeringExperience(
            project_id=project.id,
            author_id=user.id,
            title="SQLite WAL mode consideration",
            category="decision",
            summary="Enable foreign keys per connection in SQLite.",
            tags=["sqlite", "sqlalchemy"],
        )
        db.add(experience)
        db.commit()

        db.refresh(project)
        assert len(project.experiences) == 1
        assert project.owner is not None
        assert project.owner.username == "dev_lead"
    finally:
        db.close()

    overview_response = client.get("/api/system/overview")
    assert overview_response.status_code == 200
    assert overview_response.json()["counts"] == {
        "users": 1,
        "projects": 1,
        "engineering_experiences": 1,
    }


def test_cors_headers_for_frontend_origin(client: TestClient) -> None:
    response = client.options(
        "/api/health",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_not_found_returns_structured_error(client: TestClient) -> None:
    response = client.get("/api/does-not-exist")
    assert response.status_code == 404
    payload = response.json()
    assert payload["error"]["code"] == "http_404"
    assert "message" in payload["error"]
