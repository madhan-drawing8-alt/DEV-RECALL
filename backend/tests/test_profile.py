"""Tests for Step 2H profile retrieval, display name updates, validation, and isolation."""

from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app


def _make_client(tmp_path: Path) -> TestClient:
    db_file = tmp_path / "test_profile.db"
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
    client = TestClient(app)
    client._test_engine = test_engine  # type: ignore[attr-defined]
    return client


def _register(
    client: TestClient,
    *,
    email: str,
    username: str,
    full_name: str | None = None,
) -> dict:
    resp = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "username": username,
            "full_name": full_name,
            "password": "StrongPassword123!",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_profile_update_persists_validates_and_blocks_email_or_cross_user_mutation(
    tmp_path: Path,
) -> None:
    client = _make_client(tmp_path)
    with client:
        # Requires authentication.
        assert client.patch("/api/auth/me", json={"full_name": "Anon"}).status_code == 401

        user_a = _register(
            client,
            email="alice@devrecall.local",
            username="alice_dev",
            full_name="Alice Initial",
        )
        user_b = _register(
            client,
            email="bob@devrecall.local",
            username="bob_dev",
            full_name="Bob Initial",
        )

        token_a = user_a["access_token"]
        token_b = user_b["access_token"]

        # Valid display name update succeeds and persists across GET /api/auth/me.
        patch_resp = client.patch(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {token_a}"},
            json={"full_name": "  Alice Updated  "},
        )
        assert patch_resp.status_code == 200
        updated = patch_resp.json()
        assert updated["full_name"] == "Alice Updated"
        assert updated["email"] == "alice@devrecall.local"
        assert "password_hash" not in updated

        me_a = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {token_a}"},
        )
        assert me_a.status_code == 200
        assert me_a.json()["full_name"] == "Alice Updated"

        # Invalid inputs are rejected cleanly.
        assert (
            client.patch(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {token_a}"},
                json={"full_name": "   "},
            ).status_code
            == 422
        )
        assert (
            client.patch(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {token_a}"},
                json={"full_name": "A"},
            ).status_code
            == 422
        )
        assert (
            client.patch(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {token_a}"},
                json={"full_name": "X" * 101},
            ).status_code
            == 422
        )

        # Attempting to alter email, role, or another user's id is rejected cleanly.
        assert (
            client.patch(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {token_a}"},
                json={
                    "full_name": "Alice Updated",
                    "email": "hacked@devrecall.local",
                },
            ).status_code
            == 422
        )
        assert (
            client.patch(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {token_a}"},
                json={
                    "full_name": "Alice Updated",
                    "id": user_b["user"]["id"],
                },
            ).status_code
            == 422
        )

        # Verify User A's email stayed unchanged and User B was unaffected.
        me_b = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {token_b}"},
        )
        assert me_b.status_code == 200
        assert me_b.json()["full_name"] == "Bob Initial"
        assert me_b.json()["email"] == "bob@devrecall.local"

        # No user-ID mutation route exists.
        assert (
            client.patch(
                f"/api/auth/users/{user_b['user']['id']}",
                headers={"Authorization": f"Bearer {token_a}"},
                json={"full_name": "Hijacked"},
            ).status_code
            == 404
        )
    client._test_engine.dispose()  # type: ignore[attr-defined]
