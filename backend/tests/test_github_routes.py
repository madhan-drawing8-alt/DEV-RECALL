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
        self.revoked_tokens: set[str] = set()
        self.rate_limited_paths: set[str] = set()
        self.branches_by_repo: dict[str, list[dict[str, Any]]] = {
            "alice-octocat/payment-service": [
                {"name": "main", "commit": {"sha": "abc1111"}, "protected": True},
                {"name": "feat/webhook", "commit": {"sha": "def2222"}, "protected": False},
            ]
        }
        self.contents_by_repo: dict[tuple[str, str, str], Any] = {
            ("alice-octocat/payment-service", "main", ""): [
                {"name": "README.md", "path": "README.md", "type": "file", "size": 24, "sha": "sha_readme", "html_url": "https://github.com/alice-octocat/payment-service/blob/main/README.md"},
                {"name": "src", "path": "src", "type": "dir", "size": 0, "sha": "sha_src", "html_url": "https://github.com/alice-octocat/payment-service/tree/main/src"},
                {"name": "logo.png", "path": "logo.png", "type": "file", "size": 128, "sha": "sha_logo"},
                {"name": "huge.log", "path": "huge.log", "type": "file", "size": 900_000, "sha": "sha_huge"},
            ],
            ("alice-octocat/payment-service", "main", "src"): [
                {"name": "retry.py", "path": "src/retry.py", "type": "file", "size": 45, "sha": "sha_retry"},
                {"name": "raw_blob.dat", "path": "src/raw_blob.dat", "type": "file", "size": 12, "sha": "sha_raw"},
                {"name": "vendor_sub", "path": "src/vendor_sub", "type": "submodule", "size": 0, "sha": "sha_sub"},
            ],
            ("alice-octocat/payment-service", "main", "README.md"): {
                "name": "README.md",
                "path": "README.md",
                "type": "file",
                "size": 24,
                "sha": "sha_readme",
                "encoding": "base64",
                "content": "IyBQYXltZW50IFNlcnZpY2UK",  # "# Payment Service\n"
                "html_url": "https://github.com/alice-octocat/payment-service/blob/main/README.md",
            },
            ("alice-octocat/payment-service", "main", "src/retry.py"): {
                "name": "retry.py",
                "path": "src/retry.py",
                "type": "file",
                "size": 43,
                "sha": "sha_retry",
                "encoding": "base64",
                "content": "ZGVmIHJldHJ5X2NoYXJnZSgpOgogICAgcmV0dXJuIFRydWUK",
                "html_url": "https://github.com/alice-octocat/payment-service/blob/main/src/retry.py",
            },
            ("alice-octocat/payment-service", "main", "logo.png"): {
                "name": "logo.png",
                "path": "logo.png",
                "type": "file",
                "size": 128,
                "sha": "sha_logo",
                "encoding": "base64",
                "content": "iVBORw0KGgo=",
            },
            ("alice-octocat/payment-service", "main", "huge.log"): {
                "name": "huge.log",
                "path": "huge.log",
                "type": "file",
                "size": 900_000,
                "sha": "sha_huge",
                "encoding": "none",
            },
            ("alice-octocat/payment-service", "main", "src/raw_blob.dat"): {
                "name": "raw_blob.dat",
                "path": "src/raw_blob.dat",
                "type": "file",
                "size": 8,
                "sha": "sha_raw",
                "encoding": "base64",
                "content": "QUJDAAECAw==",  # contains \x00 NUL byte
            },
            ("alice-octocat/payment-service", "main", "src/vendor_sub"): {
                "name": "vendor_sub",
                "path": "src/vendor_sub",
                "type": "submodule",
                "size": 0,
                "sha": "sha_sub",
            },
        }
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
        if user_token in self.revoked_tokens:
            return httpx.Response(401, json={"message": "Bad credentials"})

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
            all_repos = self.repos_by_install_id.get(inst_id, [])
            qs = parse_qs(request.url.query.decode("utf-8"))
            per_page = int(qs.get("per_page", ["100"])[0])
            page = int(qs.get("page", ["1"])[0])
            start = (page - 1) * per_page
            return httpx.Response(
                200,
                json={
                    "total_count": len(all_repos),
                    "repositories": all_repos[start : start + per_page],
                },
            )

        if path.startswith("/app/installations/") and path.endswith("/access_tokens"):
            return httpx.Response(
                201,
                json={
                    "token": "ghs_mock_inst_secret_501",
                    "expires_at": "2026-12-31T23:59:59Z",
                },
            )

        if any(path.startswith(prefix) for prefix in self.rate_limited_paths):
            return httpx.Response(
                429,
                headers={"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1893456000"},
                json={"message": "API rate limit exceeded"},
            )

        if path.startswith("/repos/") and path.endswith("/branches"):
            parts = path.split("/")
            full_name = f"{parts[2]}/{parts[3]}"
            if full_name not in self.branches_by_repo:
                return httpx.Response(404, json={"message": "Not Found"})
            return httpx.Response(200, json=self.branches_by_repo[full_name])

        if path.startswith("/repos/") and "/contents" in path:
            parts = path.split("/")
            # /repos/{owner}/{repo}/contents[/sub/path]
            full_name = f"{parts[2]}/{parts[3]}"
            sub_path = "/".join(parts[5:]) if len(parts) > 5 else ""
            qs = parse_qs(request.url.query.decode("utf-8"))
            ref = qs.get("ref", ["main"])[0]
            key = (full_name, ref, sub_path)
            if key not in self.contents_by_repo:
                return httpx.Response(404, json={"message": "Not Found"})
            return httpx.Response(200, json=self.contents_by_repo[key])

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


def test_project_repository_linking_conflicts_isolation_and_unlink(
    tmp_path: Path,
) -> None:
    priv_pem = _generate_priv_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    transport = FakeGitHubTransport()
    client, engine, _ = _build_client(
        tmp_path,
        github_enabled=True,
        priv_pem=priv_pem,
        fernet_key=fernet_key,
        transport=transport,
    )

    try:
        with client:
            token_a, _ = _register(client, "alice_link@devrecall.local", "alice_link")
            token_b, _ = _register(client, "bob_link@devrecall.local", "bob_link")

            # Alice creates two projects + an experience on Project 1.
            proj1 = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={
                    "name": "Payment Service",
                    "description": "Billing API",
                    "technologies": ["Python"],
                },
            ).json()
            proj2 = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={"name": "Secondary Service", "technologies": ["Python"]},
            ).json()
            exp1 = client.post(
                "/api/experiences",
                headers=_headers(token_a),
                json={
                    "project_id": proj1["id"],
                    "title": "Keep Me Across Unlink",
                    "experience_type": "decision",
                    "description": "Experience data must remain intact when repo is unlinked.",
                },
            ).json()

            # Bob creates a project & connects Bob's GitHub account.
            proj_b = client.post(
                "/api/projects",
                headers=_headers(token_b),
                json={"name": "Bob Project"},
            ).json()

            # Connect Alice & Bob via OAuth.
            auth_a = client.get("/api/github/connect-url", headers=_headers(token_a)).json()[
                "authorize_url"
            ]
            state_a = parse_qs(urlparse(auth_a).query)["state"][0]
            assert (
                client.get(f"/api/github/callback?code=code_alice&state={state_a}").status_code
                == 200
            )

            auth_b = client.get("/api/github/connect-url", headers=_headers(token_b)).json()[
                "authorize_url"
            ]
            state_b = parse_qs(urlparse(auth_b).query)["state"][0]
            assert (
                client.get(f"/api/github/callback?code=code_bob&state={state_b}").status_code
                == 200
            )

            # Unlinked project returns null link cleanly.
            get_empty = client.get(
                f"/api/projects/{proj1['id']}/github/link", headers=_headers(token_a)
            )
            assert get_empty.status_code == 200
            assert get_empty.json() is None

            # Unauthorized / spoofed linking attempts must fail cleanly with 404.
            assert (
                client.post(
                    f"/api/projects/{proj1['id']}/github/link",
                    headers=_headers(token_b),
                    json={"installation_id": 777, "github_repo_id": 9901},
                ).status_code
                == 404
            )
            assert (
                client.post(
                    f"/api/projects/{proj1['id']}/github/link",
                    headers=_headers(token_a),
                    json={"installation_id": 777, "github_repo_id": 9901},  # Bob's install
                ).status_code
                == 404
            )
            assert (
                client.post(
                    f"/api/projects/{proj1['id']}/github/link",
                    headers=_headers(token_a),
                    json={"installation_id": 501, "github_repo_id": 99999999},  # Spoofed repo ID
                ).status_code
                == 404
            )

            # Valid link succeeds with authoritative GitHub metadata.
            link_resp = client.post(
                f"/api/projects/{proj1['id']}/github/link",
                headers=_headers(token_a),
                json={"installation_id": 501, "github_repo_id": 8801},
            )
            assert link_resp.status_code == 201
            link_body = link_resp.json()
            assert link_body["full_name"] == "alice-octocat/payment-service"
            assert link_body["is_private"] is True
            assert link_body["default_branch"] == "main"
            assert link_body["permissions"] == {"pull": True}
            assert link_body["index_status"] == "never_indexed"

            # ProjectResponse hydrates github_link in GET /projects and GET /projects/{id}.
            proj1_detail = client.get(
                f"/api/projects/{proj1['id']}", headers=_headers(token_a)
            ).json()
            assert proj1_detail["github_link"]["full_name"] == "alice-octocat/payment-service"
            proj_list = client.get("/api/projects", headers=_headers(token_a)).json()
            proj1_from_list = next(
                p for p in proj_list["items"] if p["id"] == proj1["id"]
            )
            assert proj1_from_list["github_link"]["github_repo_id"] == 8801

            # Duplicate links are rejected cleanly with 409 Conflict.
            dup_proj = client.post(
                f"/api/projects/{proj1['id']}/github/link",
                headers=_headers(token_a),
                json={"installation_id": 501, "github_repo_id": 8801},
            )
            assert dup_proj.status_code == 409
            assert dup_proj.json()["error"]["code"] == "project_already_linked"

            dup_repo = client.post(
                f"/api/projects/{proj2['id']}/github/link",
                headers=_headers(token_a),
                json={"installation_id": 501, "github_repo_id": 8801},
            )
            assert dup_repo.status_code == 409
            assert dup_repo.json()["error"]["code"] == "repository_already_linked"

            # Bob cannot unlink Alice's project.
            assert (
                client.delete(
                    f"/api/projects/{proj1['id']}/github/link",
                    headers=_headers(token_b),
                ).status_code
                == 404
            )

            # Alice unlinks Project 1 -> deletes ONLY the link, preserving project & experiences.
            unlink_resp = client.delete(
                f"/api/projects/{proj1['id']}/github/link",
                headers=_headers(token_a),
            )
            assert unlink_resp.status_code == 204
            assert (
                client.get(
                    f"/api/projects/{proj1['id']}/github/link",
                    headers=_headers(token_a),
                ).json()
                is None
            )
            assert (
                client.get(
                    f"/api/projects/{proj1['id']}", headers=_headers(token_a)
                ).status_code
                == 200
            )
            assert (
                client.get(
                    f"/api/experiences/{exp1['id']}", headers=_headers(token_a)
                ).status_code
                == 200
            )

            # Project 2 can now cleanly link repo 8801 after Project 1 unlinked it.
            assert (
                client.post(
                    f"/api/projects/{proj2['id']}/github/link",
                    headers=_headers(token_a),
                    json={"installation_id": 501, "github_repo_id": 8801},
                ).status_code
                == 201
            )
            # And Bob's project/experiences are unaffected.
            assert (
                client.get(
                    f"/api/projects/{proj_b['id']}", headers=_headers(token_b)
                ).status_code
                == 200
            )
    finally:
        engine.dispose()


def test_repository_pagination_search_and_upstream_401_isolation(
    tmp_path: Path,
) -> None:
    priv_pem = _generate_priv_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    transport = FakeGitHubTransport()
    # Populate 105 repositories across 2 remote GitHub pages for installation 501.
    transport.repos_by_install_id[501] = [
        {
            "id": 10000 + idx,
            "name": f"service-{idx:03d}" if idx != 42 else "billing-core",
            "full_name": (
                f"alice-octocat/service-{idx:03d}"
                if idx != 42
                else "alice-octocat/billing-core"
            ),
            "owner": {"login": "alice-octocat"},
            "private": idx % 2 == 0,
            "default_branch": "main",
            "html_url": f"https://github.com/alice-octocat/service-{idx:03d}",
            "description": "Billing core API" if idx == 42 else f"Microservice {idx}",
            "language": "Python" if idx % 3 == 0 else "TypeScript",
            "permissions": {"pull": True},
        }
        for idx in range(105)
    ]

    client, engine, _ = _build_client(
        tmp_path,
        github_enabled=True,
        priv_pem=priv_pem,
        fernet_key=fernet_key,
        transport=transport,
    )

    try:
        with client:
            token_a, _ = _register(client, "alice_page@devrecall.local", "alice_page")
            proj = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={"name": "Pagination Test"},
            ).json()

            auth_a = client.get("/api/github/connect-url", headers=_headers(token_a)).json()[
                "authorize_url"
            ]
            state_a = parse_qs(urlparse(auth_a).query)["state"][0]
            assert (
                client.get(f"/api/github/callback?code=code_alice&state={state_a}").status_code
                == 200
            )

            # Page 1 and Page 2 slicing.
            p1 = client.get(
                "/api/github/repositories?page=1&page_size=20",
                headers=_headers(token_a),
            )
            assert p1.status_code == 200
            assert p1.json()["total"] == 105
            assert p1.json()["page"] == 1
            assert p1.json()["page_size"] == 20
            assert len(p1.json()["items"]) == 20

            p6 = client.get(
                "/api/github/repositories?page=6&page_size=20",
                headers=_headers(token_a),
            )
            assert p6.status_code == 200
            assert len(p6.json()["items"]) == 5

            # Case-insensitive search across name/full_name/description.
            search_resp = client.get(
                "/api/github/repositories?q=billing",
                headers=_headers(token_a),
            )
            assert search_resp.status_code == 200
            assert search_resp.json()["total"] == 1
            assert search_resp.json()["items"][0]["full_name"] == "alice-octocat/billing-core"

            # Upstream GitHub 401 token revocation must NEVER return HTTP 401 to DEVRECALL SPA.
            transport.revoked_tokens.add("ghu_alice_secret_token_999")

            revoked_repos = client.get(
                "/api/github/repositories", headers=_headers(token_a)
            )
            assert revoked_repos.status_code == 424
            assert revoked_repos.json()["error"]["code"] == "github_token_unauthorized"

            revoked_refresh = client.get(
                "/api/github/installations?refresh=true", headers=_headers(token_a)
            )
            assert revoked_refresh.status_code == 424
            assert revoked_refresh.json()["error"]["code"] == "github_token_unauthorized"

            revoked_link = client.post(
                f"/api/projects/{proj['id']}/github/link",
                headers=_headers(token_a),
                json={"installation_id": 501, "github_repo_id": 10042},
            )
            assert revoked_link.status_code == 424
            assert revoked_link.json()["error"]["code"] == "github_token_unauthorized"

            # Confirm DEVRECALL auth session itself remains valid!
            assert (
                client.get("/api/auth/me", headers=_headers(token_a)).status_code == 200
            )
    finally:
        engine.dispose()


def test_oauth_callback_browser_redirects_cancellation_and_origin_safety(
    tmp_path: Path,
) -> None:
    priv_pem = _generate_priv_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    client, engine, _ = _build_client(
        tmp_path,
        github_enabled=True,
        priv_pem=priv_pem,
        fernet_key=fernet_key,
    )

    try:
        with client:
            token_a, _ = _register(client, "alice_cb@devrecall.local", "alice_cb")

            # 1. Valid CORS origin (127.0.0.1:5173) is remembered safely in OAuth state.
            cu_local = client.get(
                "/api/github/connect-url",
                headers={**_headers(token_a), "Origin": "http://127.0.0.1:5173"},
            )
            state_ok = parse_qs(urlparse(cu_local.json()["authorize_url"]).query)["state"][0]

            browser_ok = client.get(
                f"/api/github/callback?code=code_alice&state={state_ok}",
                headers={"Accept": "text/html,application/xhtml+xml"},
                follow_redirects=False,
            )
            assert browser_ok.status_code == 302
            assert (
                browser_ok.headers["location"]
                == "http://127.0.0.1:5173/settings?github=connected"
            )

            # Replaying the consumed state in browser mode redirects with error & no secrets.
            browser_replay = client.get(
                f"/api/github/callback?code=code_alice&state={state_ok}",
                headers={"Accept": "text/html"},
                follow_redirects=False,
            )
            assert browser_replay.status_code == 302
            assert (
                browser_replay.headers["location"]
                == "http://localhost:5173/settings?github=error&code=oauth_state_replayed"
            )

            # 2. Untrusted Origin falls back to configured default (no open redirect).
            cu_evil = client.get(
                "/api/github/connect-url",
                headers={**_headers(token_a), "Origin": "https://evil.example.com"},
            )
            state_cancel = parse_qs(urlparse(cu_evil.json()["authorize_url"]).query)[
                "state"
            ][0]

            # Browser cancellation (?error=access_denied) redirects safely and consumes state.
            browser_cancel = client.get(
                f"/api/github/callback?error=access_denied&error_description=User+denied&state={state_cancel}",
                headers={"Accept": "text/html"},
                follow_redirects=False,
            )
            assert browser_cancel.status_code == 302
            assert (
                browser_cancel.headers["location"]
                == "http://localhost:5173/settings?github=cancelled"
            )

            # Cancelled state cannot be replayed later with a code.
            replay_cancelled = client.get(
                f"/api/github/callback?code=code_alice&state={state_cancel}"
            )
            assert replay_cancelled.status_code == 400
            assert replay_cancelled.json()["error"]["code"] == "oauth_state_replayed"

            # 3. JSON API mode on cancellation still returns structured 400 JSON.
            json_cancel = client.get("/api/github/callback?error=access_denied")
            assert json_cancel.status_code == 400
            assert json_cancel.json()["error"]["code"] == "github_oauth_cancelled"
    finally:
        engine.dispose()


def _connect_and_link_alice_repo(
    client: TestClient,
    *,
    email: str = "alice_exp@devrecall.local",
    username: str = "alice_exp",
) -> tuple[str, str]:
    token_a, _ = _register(client, email, username)
    proj = client.post(
        "/api/projects",
        headers=_headers(token_a),
        json={"name": "Explorer Repo Project", "technologies": ["Python"]},
    ).json()
    auth_url = client.get("/api/github/connect-url", headers=_headers(token_a)).json()[
        "authorize_url"
    ]
    state = parse_qs(urlparse(auth_url).query)["state"][0]
    assert client.get(f"/api/github/callback?code=code_alice&state={state}").status_code == 200
    link = client.post(
        f"/api/projects/{proj['id']}/github/link",
        headers=_headers(token_a),
        json={"installation_id": 501, "github_repo_id": 8801},
    )
    assert link.status_code == 201
    return token_a, proj["id"]


def test_repository_explorer_branches_tree_and_source_viewer(
    tmp_path: Path,
) -> None:
    priv_pem = _generate_priv_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    client, engine, TestingSessionLocal = _build_client(
        tmp_path,
        github_enabled=True,
        priv_pem=priv_pem,
        fernet_key=fernet_key,
    )
    try:
        with client:
            token_a, project_id = _connect_and_link_alice_repo(client)

            branches_resp = client.get(
                f"/api/projects/{project_id}/github/branches",
                headers=_headers(token_a),
            )
            assert branches_resp.status_code == 200
            branches_body = branches_resp.json()
            assert branches_body["default_branch"] == "main"
            assert [b["name"] for b in branches_body["items"]] == ["main", "feat/webhook"]

            root_tree = client.get(
                f"/api/projects/{project_id}/github/tree",
                headers=_headers(token_a),
            )
            assert root_tree.status_code == 200
            tree_body = root_tree.json()
            assert tree_body["full_name"] == "alice-octocat/payment-service"
            assert tree_body["ref"] == "main"
            # Directories sort before files alphabetically.
            assert tree_body["items"][0]["entry_type"] == "dir"
            assert tree_body["items"][0]["name"] == "src"
            assert [e["name"] for e in tree_body["items"]] == [
                "src",
                "huge.log",
                "logo.png",
                "README.md",
            ]

            sub_tree = client.get(
                f"/api/projects/{project_id}/github/tree?path=src&ref=main",
                headers=_headers(token_a),
            )
            assert sub_tree.status_code == 200
            assert [e["path"] for e in sub_tree.json()["items"]] == [
                "src/raw_blob.dat",
                "src/retry.py",
                "src/vendor_sub",
            ]

            file_resp = client.get(
                f"/api/projects/{project_id}/github/file?path=src/retry.py&ref=main",
                headers=_headers(token_a),
            )
            assert file_resp.status_code == 200
            file_body = file_resp.json()
            assert file_body["viewable"] is True
            assert file_body["language"] == "python"
            assert file_body["is_binary"] is False
            assert file_body["is_too_large"] is False
            assert file_body["line_count"] == 2
            assert "def retry_charge():" in file_body["content"]
            assert "ghs_mock_inst_secret_501" not in file_resp.text
            assert "ghu_alice_secret_token_999" not in file_resp.text

            # Installation access token remains ephemeral (never persisted in SQLite).
            with TestingSessionLocal() as db:
                row_dump = str(
                    db.execute(
                        select(
                            GitHubConnection.encrypted_access_token,
                        )
                    ).all()
                )
                assert "ghs_mock_inst_secret_501" not in row_dump
    finally:
        engine.dispose()


def test_repository_explorer_safeguards_binary_large_traversal_and_rate_limit(
    tmp_path: Path,
) -> None:
    priv_pem = _generate_priv_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    transport = FakeGitHubTransport()
    client, engine, _ = _build_client(
        tmp_path,
        github_enabled=True,
        priv_pem=priv_pem,
        fernet_key=fernet_key,
        transport=transport,
    )
    try:
        with client:
            token_a, project_id = _connect_and_link_alice_repo(
                client, email="alice_safe@devrecall.local", username="alice_safe"
            )

            # Path traversal and bad ref rejected cleanly with 400.
            assert (
                client.get(
                    f"/api/projects/{project_id}/github/tree?path=../secrets",
                    headers=_headers(token_a),
                ).status_code
                == 400
            )
            assert (
                client.get(
                    f"/api/projects/{project_id}/github/file?path=../../etc/passwd",
                    headers=_headers(token_a),
                ).status_code
                == 400
            )
            assert (
                client.get(
                    f"/api/projects/{project_id}/github/tree?ref=main..evil",
                    headers=_headers(token_a),
                ).status_code
                == 400
            )

            # Binary extension safeguard.
            png_resp = client.get(
                f"/api/projects/{project_id}/github/file?path=logo.png",
                headers=_headers(token_a),
            )
            assert png_resp.status_code == 200
            assert png_resp.json()["viewable"] is False
            assert png_resp.json()["is_binary"] is True
            assert png_resp.json()["content"] is None

            # Binary content (NUL bytes) safeguard.
            nul_resp = client.get(
                f"/api/projects/{project_id}/github/file?path=src/raw_blob.dat",
                headers=_headers(token_a),
            )
            assert nul_resp.status_code == 200
            assert nul_resp.json()["viewable"] is False
            assert nul_resp.json()["is_binary"] is True
            assert nul_resp.json()["content"] is None

            # Large file (>512 KB) safeguard.
            huge_resp = client.get(
                f"/api/projects/{project_id}/github/file?path=huge.log",
                headers=_headers(token_a),
            )
            assert huge_resp.status_code == 200
            assert huge_resp.json()["viewable"] is False
            assert huge_resp.json()["is_too_large"] is True
            assert huge_resp.json()["content"] is None

            # Unsupported entry type (submodule).
            sub_resp = client.get(
                f"/api/projects/{project_id}/github/file?path=src/vendor_sub",
                headers=_headers(token_a),
            )
            assert sub_resp.status_code == 200
            assert sub_resp.json()["viewable"] is False
            assert "submodule" in (sub_resp.json()["unsupported_reason"] or "")

            # Calling tree on a file path fails cleanly with 400.
            not_dir = client.get(
                f"/api/projects/{project_id}/github/tree?path=README.md",
                headers=_headers(token_a),
            )
            assert not_dir.status_code == 400
            assert not_dir.json()["error"]["code"] == "path_is_not_directory"

            # GitHub API rate limit returns clean 429 github_rate_limited.
            transport.rate_limited_paths.add("/repos/alice-octocat/payment-service/contents")
            rate_resp = client.get(
                f"/api/projects/{project_id}/github/tree",
                headers=_headers(token_a),
            )
            assert rate_resp.status_code == 429
            assert rate_resp.json()["error"]["code"] == "github_rate_limited"
    finally:
        engine.dispose()


def test_repository_explorer_ownership_isolation_and_unlinked_project(
    tmp_path: Path,
) -> None:
    priv_pem = _generate_priv_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    client, engine, _ = _build_client(
        tmp_path,
        github_enabled=True,
        priv_pem=priv_pem,
        fernet_key=fernet_key,
    )
    try:
        with client:
            token_a, project_a = _connect_and_link_alice_repo(
                client, email="alice_iso@devrecall.local", username="alice_iso"
            )
            token_b, _ = _register(client, "bob_iso@devrecall.local", "bob_iso")
            unlinked_proj = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={"name": "Unlinked Project"},
            ).json()

            # Unlinked project returns 404 github_link_not_found.
            assert (
                client.get(
                    f"/api/projects/{unlinked_proj['id']}/github/tree",
                    headers=_headers(token_a),
                ).status_code
                == 404
            )

            # Bob cannot explore Alice's linked repository.
            for suffix in ("branches", "tree", "file?path=README.md"):
                resp = client.get(
                    f"/api/projects/{project_a}/github/{suffix}",
                    headers=_headers(token_b),
                )
                assert resp.status_code == 404
    finally:
        engine.dispose()
