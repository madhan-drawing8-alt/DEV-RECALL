"""Comprehensive Phase 2 tests for auth, isolation, CRUD, search, dashboard, and migrations."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import sessionmaker

from app.core.config import get_settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.models import User


@pytest.fixture()
def client(tmp_path: Path) -> TestClient:
    """Provide a FastAPI TestClient backed by an isolated migrated SQLite DB."""
    db_file = tmp_path / "test_phase2.db"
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

    app.dependency_overrides[get_db] = override_get_db
    app.state.test_engine = test_engine

    with TestClient(app) as test_client:
        yield test_client

    test_engine.dispose()


def _register_user(
    client: TestClient,
    *,
    email: str,
    username: str,
    password: str = "StrongPass123!",
    full_name: str | None = None,
) -> dict:
    resp = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "username": username,
            "full_name": full_name,
            "password": password,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_user_registration_hashes_password_and_rejects_duplicates(
    client: TestClient,
) -> None:
    payload = _register_user(
        client,
        email="Alice@Example.com",
        username="alice_dev",
        full_name="Alice Dev",
        password="MySecretPassword1!",
    )
    assert payload["token_type"] == "bearer"
    assert payload["user"]["email"] == "alice@example.com"
    assert payload["user"]["username"] == "alice_dev"
    assert "password_hash" not in payload["user"]

    # Confirm plain-text password is not stored in SQLite.
    override = client.app.dependency_overrides[get_db]
    db = next(override())
    try:
        stored_user = db.query(User).filter(User.email == "alice@example.com").one()
        assert stored_user.password_hash is not None
        assert stored_user.password_hash != "MySecretPassword1!"
        assert stored_user.password_hash.startswith("pbkdf2_sha256$")
    finally:
        db.close()

    # Duplicate email and duplicate username must be rejected with 409.
    dup_email = client.post(
        "/api/auth/register",
        json={
            "email": "alice@example.com",
            "username": "alice_other",
            "password": "StrongPass123!",
        },
    )
    assert dup_email.status_code == 409

    dup_username = client.post(
        "/api/auth/register",
        json={
            "email": "other@example.com",
            "username": "ALICE_DEV",
            "password": "StrongPass123!",
        },
    )
    assert dup_username.status_code == 409


def test_login_invalid_credentials_and_logout_revocation(
    client: TestClient,
) -> None:
    _register_user(
        client,
        email="bob@example.com",
        username="bob_eng",
        password="CorrectPassword99",
    )

    # Wrong password -> 401
    bad_pw = client.post(
        "/api/auth/login",
        json={"identifier": "bob@example.com", "password": "WrongPassword"},
    )
    assert bad_pw.status_code == 401

    # Unknown user -> 401
    bad_user = client.post(
        "/api/auth/login",
        json={"identifier": "nobody@example.com", "password": "CorrectPassword99"},
    )
    assert bad_user.status_code == 401

    # Valid login by username -> 200
    good = client.post(
        "/api/auth/login",
        json={"identifier": "bob_eng", "password": "CorrectPassword99"},
    )
    assert good.status_code == 200
    token = good.json()["access_token"]

    me_resp = client.get("/api/auth/me", headers=_auth_headers(token))
    assert me_resp.status_code == 200
    assert me_resp.json()["username"] == "bob_eng"

    # Logout revokes the session token immediately.
    logout_resp = client.post("/api/auth/logout", headers=_auth_headers(token))
    assert logout_resp.status_code == 200

    after_logout = client.get("/api/auth/me", headers=_auth_headers(token))
    assert after_logout.status_code == 401


def test_protected_endpoints_require_valid_bearer_token(
    client: TestClient,
) -> None:
    protected_gets = [
        "/api/auth/me",
        "/api/projects",
        "/api/experiences",
        "/api/search?q=test",
        "/api/dashboard",
    ]
    for path in protected_gets:
        unauth = client.get(path)
        assert unauth.status_code == 401, path

        tampered = client.get(path, headers=_auth_headers("invalid.jwt.token"))
        assert tampered.status_code == 401, path


def test_project_crud_and_validation(client: TestClient) -> None:
    auth = _register_user(client, email="p1@example.com", username="proj_owner")
    headers = _auth_headers(auth["access_token"])

    # Invalid inputs -> 422
    bad_name = client.post("/api/projects", json={"name": "   "}, headers=headers)
    assert bad_name.status_code == 422

    bad_url = client.post(
        "/api/projects",
        json={"name": "Bad URL", "repository_url": "ftp://invalid.example.com"},
        headers=headers,
    )
    assert bad_url.status_code == 422

    # Create
    created = client.post(
        "/api/projects",
        json={
            "name": "Telemetry Core",
            "description": "Ingestion service",
            "technologies": ["Python", "FastAPI", "python"],
            "repository_url": "https://github.com/org/telemetry-core",
        },
        headers=headers,
    )
    assert created.status_code == 201
    proj = created.json()
    assert proj["name"] == "Telemetry Core"
    assert proj["technologies"] == ["Python", "FastAPI"]
    assert proj["experience_count"] == 0

    # List & Get
    listed = client.get("/api/projects?page=1&page_size=10", headers=headers)
    assert listed.status_code == 200
    assert listed.json()["total"] == 1

    fetched = client.get(f"/api/projects/{proj['id']}", headers=headers)
    assert fetched.status_code == 200
    assert fetched.json()["id"] == proj["id"]

    # Update
    updated = client.patch(
        f"/api/projects/{proj['id']}",
        json={
            "name": "Telemetry Core v2",
            "technologies": ["Python", "FastAPI", "SQLite"],
        },
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Telemetry Core v2"
    assert updated.json()["technologies"] == ["Python", "FastAPI", "SQLite"]

    # Delete
    deleted = client.delete(f"/api/projects/{proj['id']}", headers=headers)
    assert deleted.status_code == 204

    after_delete = client.get(f"/api/projects/{proj['id']}", headers=headers)
    assert after_delete.status_code == 404


def test_experience_crud_search_dashboard_and_user_isolation(
    client: TestClient,
) -> None:
    user_a = _register_user(client, email="a@example.com", username="user_a")
    user_b = _register_user(client, email="b@example.com", username="user_b")
    headers_a = _auth_headers(user_a["access_token"])
    headers_b = _auth_headers(user_b["access_token"])

    # Both users can create projects with identical names without slug collision errors.
    proj_a = client.post(
        "/api/projects",
        json={"name": "Shared Name", "technologies": ["Python", "SQLite"]},
        headers=headers_a,
    ).json()
    proj_b = client.post(
        "/api/projects",
        json={"name": "Shared Name", "technologies": ["Go"]},
        headers=headers_b,
    ).json()
    assert proj_a["id"] != proj_b["id"]

    # Invalid experience type -> 422
    invalid_type = client.post(
        "/api/experiences",
        json={
            "project_id": proj_a["id"],
            "title": "Invalid type",
            "experience_type": "unknown_type",
            "description": "Should fail",
        },
        headers=headers_a,
    )
    assert invalid_type.status_code == 422

    # User B cannot create an experience under User A's project.
    cross_create = client.post(
        "/api/experiences",
        json={
            "project_id": proj_a["id"],
            "title": "Unauthorized attach",
            "experience_type": "bug",
            "description": "Should not be allowed",
        },
        headers=headers_b,
    )
    assert cross_create.status_code == 404

    # User A creates two experiences of different types.
    exp_bug = client.post(
        "/api/experiences",
        json={
            "project_id": proj_a["id"],
            "title": "SQLite foreign key cascade skipped",
            "experience_type": "bug",
            "description": "ON DELETE CASCADE did not fire on raw connection.",
            "problem_context": "SQLite disables foreign_keys pragma by default.",
            "implementation_details": "Attach SQLAlchemy connect event listener.",
            "technologies": ["SQLite", "SQLAlchemy"],
            "verification_status": "verified",
            "resolution": "Verified with pytest cascade delete test.",
            "source_ref": "backend/app/db/session.py:28",
        },
        headers=headers_a,
    )
    assert exp_bug.status_code == 201
    bug_id = exp_bug.json()["id"]

    exp_decision = client.post(
        "/api/experiences",
        json={
            "project_id": proj_a["id"],
            "title": "Use PBKDF2-SHA256 for password hashing",
            "experience_type": "decision",
            "description": "Avoid native DLL blocks under Windows App Control.",
            "technologies": ["Python", "Security"],
            "verification_status": "verified",
        },
        headers=headers_a,
    )
    assert exp_decision.status_code == 201
    decision_id = exp_decision.json()["id"]

    # User B creates one experience in their own project.
    client.post(
        "/api/experiences",
        json={
            "project_id": proj_b["id"],
            "title": "User B private note",
            "experience_type": "solution",
            "description": "Private solution for User B only.",
            "technologies": ["Go"],
        },
        headers=headers_b,
    )

    # User A isolation checks against User B's project and vice versa.
    assert (
        client.get(f"/api/projects/{proj_a['id']}", headers=headers_b).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/projects/{proj_a['id']}",
            json={"name": "Hijacked"},
            headers=headers_b,
        ).status_code
        == 404
    )
    assert (
        client.delete(f"/api/projects/{proj_a['id']}", headers=headers_b).status_code
        == 404
    )
    assert (
        client.get(f"/api/experiences/{bug_id}", headers=headers_b).status_code == 404
    )
    assert (
        client.patch(
            f"/api/experiences/{bug_id}",
            json={"title": "Hijacked"},
            headers=headers_b,
        ).status_code
        == 404
    )
    assert (
        client.delete(f"/api/experiences/{bug_id}", headers=headers_b).status_code
        == 404
    )

    # Filter experiences by type and project for User A.
    filtered = client.get(
        f"/api/experiences?project_id={proj_a['id']}&experience_type=bug",
        headers=headers_a,
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["id"] == bug_id

    # Update experience
    patched = client.patch(
        f"/api/experiences/{decision_id}",
        json={"verification_status": "deprecated", "title": "Updated decision title"},
        headers=headers_a,
    )
    assert patched.status_code == 200
    assert patched.json()["verification_status"] == "deprecated"
    assert patched.json()["title"] == "Updated decision title"

    # Search by problem_context, technology, and type (strictly isolated).
    search_context = client.get("/api/search?q=pragma", headers=headers_a)
    assert search_context.status_code == 200
    assert search_context.json()["total"] == 1
    assert search_context.json()["items"][0]["id"] == bug_id

    search_tech = client.get(
        "/api/search?technology=SQLAlchemy", headers=headers_a
    )
    assert search_tech.status_code == 200
    assert search_tech.json()["total"] == 1

    # User B searching for User A's keyword gets 0 results.
    search_b = client.get("/api/search?q=pragma", headers=headers_b)
    assert search_b.status_code == 200
    assert search_b.json()["total"] == 0

    # Dashboard statistics reflect only the authenticated user's records.
    dash_a = client.get("/api/dashboard", headers=headers_a)
    assert dash_a.status_code == 200
    stats_a = dash_a.json()
    assert stats_a["total_projects"] == 1
    assert stats_a["total_experiences"] == 2
    assert stats_a["experiences_by_type"]["bug"] == 1
    assert stats_a["experiences_by_type"]["decision"] == 1
    assert stats_a["experiences_by_type"]["implementation"] == 0
    assert len(stats_a["recent_experiences"]) == 2
    assert len(stats_a["recent_projects"]) == 1
    assert stats_a["recent_projects"][0]["experience_count"] == 2

    dash_b = client.get("/api/dashboard", headers=headers_b)
    assert dash_b.status_code == 200
    assert dash_b.json()["total_projects"] == 1
    assert dash_b.json()["total_experiences"] == 1

    # Delete experience
    del_exp = client.delete(f"/api/experiences/{bug_id}", headers=headers_a)
    assert del_exp.status_code == 204
    assert (
        client.get(f"/api/experiences/{bug_id}", headers=headers_a).status_code == 404
    )


def test_safe_migration_preserves_existing_phase1_data(tmp_path: Path) -> None:
    """Verify migrations upgrade a Phase 1.5 SQLite DB without deleting existing rows."""
    db_file = tmp_path / "legacy_phase1.db"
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
                """
                INSERT INTO users (id, email, username, role, is_active, created_at, updated_at)
                VALUES ('u1', 'legacy@example.com', 'legacy_user', 'developer', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')
                """
            )
        )

    Base.metadata.create_all(bind=engine)
    run_migrations(engine)
    # Second run must remain idempotent.
    run_migrations(engine)

    inspector = inspect(engine)
    assert "auth_sessions" in inspector.get_table_names()
    assert "schema_migrations" in inspector.get_table_names()
    assert "password_hash" in {c["name"] for c in inspector.get_columns("users")}
    assert "technologies" in {c["name"] for c in inspector.get_columns("projects")}
    assert "implementation_details" in {
        c["name"] for c in inspector.get_columns("engineering_experiences")
    }

    with engine.connect() as conn:
        user_count = conn.execute(text("SELECT COUNT(*) FROM users")).scalar_one()
        assert user_count == 1
        assert hash_password("VerifySettingsCheck1!") != ""
        assert get_settings().jwt_algorithm == "HS256"

    engine.dispose()
