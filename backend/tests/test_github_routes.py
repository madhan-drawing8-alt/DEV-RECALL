"""Mocked route integration tests for Phase 5 Milestone 1 GitHub App API."""

from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import logging
import pytest
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_github_service
from app.core.config import Settings
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.models.github import GitHubConnection
from app.services.github import GitHubService


def _generate_priv_pem() -> str:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")


class FakeGitHubTransport:
    """Mock GitHub OAuth + REST API responder keyed by OAuth code/token."""

    def __init__(self) -> None:
        self.users_by_token: dict[str, dict[str, Any]] = {
            "ghu_alice_secret_token_999": {
                "id": 1001,
                "login": "alice-octocat",
                "avatar_url": "https://avatars.githubusercontent.com/u/1001",
            },
            "ghu_bob_secret_token_888": {
                "id": 2002,
                "login": "bob-dev",
                "avatar_url": "https://avatars.githubusercontent.com/u/2002",
            },
        }
        self.installations_by_token: dict[str, list[dict[str, Any]]] = {
            "ghu_alice_secret_token_999": [
                {
                    "id": 501,
                    "account": {"login": "alice-octocat", "type": "User"},
                    "repository_selection": "selected",
                    "permissions": {"contents": "read", "metadata": "read"},
                }
            ],
            "ghu_bob_secret_token_888": [
                {
                    "id": 777,
                    "account": {"login": "bob-org", "type": "Organization"},
                    "repository_selection": "selected",
                    "permissions": {"contents": "read", "metadata": "read"},
                }
            ],
        }
        self.repos_by_install_id: dict[int, list[dict[str, Any]]] = {
            501: [
                {
                    "id": 8801,
                    "name": "payment-service",
                    "full_name": "alice-octocat/payment-service",
                    "owner": {"login": "alice-octocat"},
                    "private": True,
                    "default_branch": "main",
                    "html_url": "https://github.com/alice-octocat/payment-service",
                    "description": "Private billing service",
                    "language": "Python",
                    "permissions": {"pull": True, "push": False, "admin": False},
                }
            ],
            777: [
                {
                    "id": 9901,
                    "name": "bob-infra",
                    "full_name": "bob-org/bob-infra",
                    "owner": {"login": "bob-org"},
                    "private": True,
                    "default_branch": "main",
                    "html_url": "https://github.com/bob-org/bob-infra",
                    "description": "Bob infra repo",
                    "language": "TypeScript",
                    "permissions": {"pull": True, "push": False, "admin": False},
                }
            ],
        }

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/login/oauth/access_token":
            body = request.content.decode("utf-8")
            token = (
                "ghu_alice_secret_token_999"
                if "code_alice" in body
                else "ghu_bob_secret_token_888"
            )
            return httpx.Response(
                200,
                json={
                    "access_token": token,
                    "token_type": "bearer",
                    "expires_in": 28800,
                },
            )

        auth = request.headers.get("Authorization", "")
        user_token = auth.replace("Bearer ", "").strip()

        if path == "/user":
            user = self.users_by_token.get(user_token)
            if not user:
                return httpx.Response(401, json={"message": "Bad credentials"})
            return httpx.Response(200, json=user)

        if path == "/user/installations":
            installs = self.installations_by_token.get(user_token)
            if installs is None:
                return httpx.Response(401, json={"message": "Bad credentials"})
            return httpx.Response(200, json={"installations": installs})

        if path.startswith("/user/installations/") and path.endswith("/repositories"):
            inst_id = int(path.split("/")[3])
            allowed_ids = {
                i["id"] for i in self.installations_by_token.get(user_token, [])
            }
            if inst_id not in allowed_ids:
                return httpx.Response(404, json={"message": "Not Found"})
            return httpx.Response(
                200, json={"repositories": self.repos_by_install_id.get(inst_id, [])}
            )

        return httpx.Response(404, json={"message": "Unhandled mock route"})


def _build_client(
    tmp_path: Path,
    *,
    github_enabled: bool = True,
    client_secret: str | None = "test-client-secret",
    priv_pem: str | None = None,
    fernet_key: str | None = None,
    transport: FakeGitHubTransport | None = None,
) -> tuple[TestClient, Engine, Any]:
    db_file = tmp_path / "github_routes.db"
    test_engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(test_engine, "connect")
    def _set_pragma(dbapi_connection: Any, _: Any) -> None:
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

    def override_get_db() -> Any:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    gh_settings = Settings(
        _env_file=None,
        github_enabled=github_enabled,
        github_app_id="123456",
        github_app_slug="devrecall-app",
        github_client_id="Iv1.devrecall",
        github_client_secret=client_secret,
        github_app_private_key=priv_pem,
        github_token_encryption_key=fernet_key,
        github_oauth_redirect_uri="http://127.0.0.1:8000/api/github/callback",
    )
    mock_transport = transport or FakeGitHubTransport()
    github_service = GitHubService(
        settings=gh_settings,
        http_client_factory=lambda _: httpx.AsyncClient(
            transport=httpx.MockTransport(mock_transport)
        ),
    )

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_github_service] = lambda: github_service

    return TestClient(app), test_engine, TestingSessionLocal


def _register(client: TestClient, email: str, username: str) -> tuple[str, str]:
    resp = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "username": username,
            "full_name": username.title(),
            "password": "StrongPassword123!",
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    return data["access_token"], data["user"]["id"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_github_routes_require_auth_and_handle_disabled_config(
    tmp_path: Path,
) -> None:
    client, engine, _ = _build_client(tmp_path, github_enabled=False)

    try:
        with client:
            assert client.get("/api/github/status").status_code == 401
            assert client.get("/api/github/connect-url").status_code == 401
            assert client.get("/api/github/installations").status_code == 401
            assert client.get("/api/github/repositories").status_code == 401
            assert client.delete("/api/github/connection").status_code == 401

            token, _ = _register(client, "gh_disabled@devrecall.local", "gh_disabled")
            status_resp = client.get("/api/github/status", headers=_headers(token))
            assert status_resp.status_code == 200
            body = status_resp.json()
            assert body["status"] == "disabled"
            assert body["configured"] is False
            assert body["connected"] is False

            connect_resp = client.get(
                "/api/github/connect-url", headers=_headers(token)
            )
            assert connect_resp.status_code == 503
            assert connect_resp.json()["error"]["code"] == "github_not_configured"
    finally:
        engine.dispose()


def test_github_oauth_flow_encryption_isolation_and_disconnect(
    tmp_path: Path,
) -> None:
    priv_pem = _generate_priv_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    client, engine, SessionLocal = _build_client(
        tmp_path,
        github_enabled=True,
        priv_pem=priv_pem,
        fernet_key=fernet_key,
    )

    try:
        with client:
            token_a, user_a = _register(client, "alice_gh@devrecall.local", "alice_gh")
            token_b, _ = _register(client, "bob_gh@devrecall.local", "bob_gh")

            # Verify Phase 1-4 health endpoint remains intact.
            assert client.get("/api/health").status_code == 200

            # Step 1: Status shows ready & disconnected; never exposes keys/secrets.
            st = client.get("/api/github/status", headers=_headers(token_a)).json()
            assert st["status"] == "ready"
            assert st["connected"] is False
            assert "PRIVATE KEY" not in str(st)
            assert fernet_key not in str(st)

            # Step 2: Connect URL returns GitHub authorize URL with signed state.
            connect = client.get("/api/github/connect-url", headers=_headers(token_a))
            assert connect.status_code == 200
            auth_url = connect.json()["authorize_url"]
            assert connect.json()["install_url"].endswith("/apps/devrecall-app/installations/new")
            state_a = parse_qs(urlparse(auth_url).query)["state"][0]

            # Bob cannot hijack Alice's state on callback.
            hijack = client.get(
                f"/api/github/callback?code=code_alice&state={state_a}",
                headers=_headers(token_b),
            )
            assert hijack.status_code == 403
            assert hijack.json()["error"]["code"] == "oauth_state_user_mismatch"

            # Alice completes OAuth callback (works cleanly even on top-level redirect).
            cb = client.get(f"/api/github/callback?code=code_alice&state={state_a}")
            assert cb.status_code == 200
            cb_body = cb.json()
            assert cb_body["connected"] is True
            assert cb_body["github_login"] == "alice-octocat"
            assert len(cb_body["installations"]) == 1
            assert cb_body["installations"][0]["installation_id"] == 501
            assert cb_body["installations"][0]["read_only_verified"] is True
            assert "ghu_alice_secret_token_999" not in str(cb_body)

            # Replaying the exact same state MUST fail.
            replay = client.get(f"/api/github/callback?code=code_alice&state={state_a}")
            assert replay.status_code == 400
            assert replay.json()["error"]["code"] == "oauth_state_replayed"

            # Raw OAuth token must NEVER be stored plaintext in SQLite.
            with SessionLocal() as db:
                row = db.scalar(
                    select(GitHubConnection).where(GitHubConnection.user_id == user_a)
                )
                assert row is not None
                assert row.encrypted_access_token != "ghu_alice_secret_token_999"
                assert "ghu_alice_secret_token_999" not in row.encrypted_access_token

            # Alice sees her installations and read-only repositories.
            insts = client.get("/api/github/installations", headers=_headers(token_a))
            assert insts.status_code == 200
            assert insts.json()["total"] == 1

            repos_a = client.get("/api/github/repositories", headers=_headers(token_a))
            assert repos_a.status_code == 200
            assert repos_a.json()["total"] == 1
            assert repos_a.json()["items"][0]["full_name"] == "alice-octocat/payment-service"
            assert repos_a.json()["items"][0]["permissions"] == {"pull": True}

            # Bob connects separately -> strict cross-user isolation!
            assert (
                client.get("/api/github/repositories", headers=_headers(token_b)).status_code
                == 400
            )
            connect_b = client.get(
                "/api/github/connect-url", headers=_headers(token_b)
            ).json()
            state_b = parse_qs(urlparse(connect_b["authorize_url"]).query)["state"][0]
            assert (
                client.get(
                    f"/api/github/callback?code=code_bob&state={state_b}",
                    headers=_headers(token_b),
                ).status_code
                == 200
            )
            # Bob passing Alice's installation_id gets 404.
            assert (
                client.get(
                    "/api/github/repositories?installation_id=501",
                    headers=_headers(token_b),
                ).status_code
                == 404
            )
            repos_b = client.get("/api/github/repositories", headers=_headers(token_b))
            assert repos_b.status_code == 200
            assert [r["full_name"] for r in repos_b.json()["items"]] == ["bob-org/bob-infra"]

            # Disconnecting Alice clears Alice's GitHub records cleanly without touching Bob.
            disc = client.delete("/api/github/connection", headers=_headers(token_a))
            assert disc.status_code == 200
            assert disc.json()["disconnected"] is True
            assert disc.json()["removed_installations"] == 1

            assert (
                client.get("/api/github/status", headers=_headers(token_a)).json()["connected"]
                is False
            )
            assert (
                client.get("/api/github/status", headers=_headers(token_b)).json()["connected"]
                is True
            )
    finally:
        engine.dispose()


def test_uvicorn_access_log_redacts_oauth_callback_query_params(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    client, engine, _ = _build_client(tmp_path, github_enabled=False)
    access_logger = logging.getLogger("uvicorn.access")
    previous_propagate = access_logger.propagate

    try:
        access_logger.propagate = True
        with client:
            with caplog.at_level(logging.INFO, logger="uvicorn.access"):
                # Simulate Uvicorn's exact access log format for callback & normal routes.
                access_logger.info(
                    '%s - "%s %s HTTP/%s" %d',
                    "127.0.0.1:54321",
                    "GET",
                    "/api/github/callback?code=sensitive_oauth_code_123&state=sensitive_jwt_state_xyz",
                    "1.1",
                    200,
                )
                access_logger.info(
                    '%s - "%s %s HTTP/%s" %d',
                    "127.0.0.1:54321",
                    "GET",
                    "/api/search?q=postgres&page=2",
                    "1.1",
                    200,
                )

        messages = [rec.getMessage() for rec in caplog.records if rec.name == "uvicorn.access"]
        assert any("/api/github/callback?[REDACTED]" in m for m in messages)
        assert all("sensitive_oauth_code_123" not in m for m in messages)
        assert all("sensitive_jwt_state_xyz" not in m for m in messages)
        assert any("/api/search?q=postgres&page=2" in m for m in messages)
    finally:
        access_logger.propagate = previous_propagate
        engine.dispose()
