"""Tests for Milestone 6 Read-Only Pull Request Intelligence & Permission Gating."""

from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

from app.api.deps import (
    get_agent_service,
    get_github_service,
    get_hindsight_service,
    get_pull_request_service,
)
from app.core.config import Settings
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.services.agent import AgentService
from app.services.code_index import CodeIndexService
from app.services.github import GitHubService
from app.services.hindsight import HindsightService, build_project_bank_id
from app.services.pull_request import PullRequestIntelligenceService
from tests.test_agent_routes import FakeHindsightClient, FakeLLMProvider, _recall_item
from tests.test_code_index import FakeIndexGitHubTransport
from tests.test_github_routes import _generate_priv_pem, _headers, _register


class FakePRGitHubTransport(FakeIndexGitHubTransport):
    """Extends mock transport with GitHub PR list, detail, changed files, and permission flags."""

    def __init__(self, *, grant_pr_permission: bool = True) -> None:
        super().__init__()
        if grant_pr_permission:
            self.installations_by_token["ghu_alice_secret_token_999"][0]["permissions"] = {
                "contents": "read",
                "metadata": "read",
                "pull_requests": "read",
            }
        self.requested_token_permissions: list[dict[str, str]] = []
        self.pulls = [
            {
                "number": 42,
                "title": "Fix payment webhook retry backoff",
                "state": "open",
                "draft": False,
                "user": {"login": "alice-octocat"},
                "head": {"ref": "fix/webhook-retry"},
                "base": {"ref": "main"},
                "html_url": "https://github.com/alice-octocat/payment-service/pull/42",
                "body": "Adds idempotency handling to retry_payment_charge.",
                "created_at": "2026-12-10T10:00:00Z",
                "updated_at": "2026-12-11T12:00:00Z",
                "merged_at": None,
                "additions": 18,
                "deletions": 4,
                "changed_files": 2,
            }
        ]
        self.pr_files = [
            {
                "filename": "src/payments.py",
                "status": "modified",
                "additions": 15,
                "deletions": 2,
                "changes": 17,
                "patch": "@@ -3,4 +3,7 @@\n def retry_payment_charge(invoice_id: str) -> bool:\n+    # retry charge\n     return invoice_id.startswith('inv_')",
            },
            {
                "filename": ".env",
                "status": "modified",
                "additions": 3,
                "deletions": 2,
                "changes": 5,
                "patch": "+SECRET_TOKEN=should_never_leak",
            },
        ]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path

        if path.startswith("/app/installations/") and path.endswith("/access_tokens"):
            import json as _json

            payload = _json.loads(request.content.decode("utf-8"))
            self.requested_token_permissions.append(dict(payload.get("permissions") or {}))
            return super().__call__(request)

        if path == "/repos/alice-octocat/payment-service/pulls":
            return httpx.Response(200, json=self.pulls)

        if path == "/repos/alice-octocat/payment-service/pulls/42":
            return httpx.Response(200, json=self.pulls[0])

        if path == "/repos/alice-octocat/payment-service/pulls/42/files":
            return httpx.Response(200, json=self.pr_files)

        return super().__call__(request)


def _build_pr_client(
    tmp_path: Path,
    *,
    grant_pr_permission: bool = True,
) -> tuple[
    TestClient,
    Engine,
    FakeHindsightClient,
    FakeLLMProvider,
    FakePRGitHubTransport,
]:
    db_file = tmp_path / "pr_intel.db"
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

    fake_hs = FakeHindsightClient()
    hs_service = HindsightService(
        settings=Settings(_env_file=None, hindsight_enabled=True, hindsight_api_key="hs-test"),
        client_factory=lambda _: fake_hs,
    )
    fake_llm = FakeLLMProvider(enabled=True, configured=True)
    gh_settings = Settings(
        _env_file=None,
        github_enabled=True,
        github_app_id="123456",
        github_app_slug="devrecall-app",
        github_client_id="Iv1.devrecall",
        github_client_secret="test-client-secret",
        github_app_private_key=_generate_priv_pem(),
        github_token_encryption_key=Fernet.generate_key().decode("ascii"),
        github_oauth_redirect_uri="http://127.0.0.1:8000/api/github/callback",
    )
    transport = FakePRGitHubTransport(grant_pr_permission=grant_pr_permission)
    gh_service = GitHubService(
        settings=gh_settings,
        http_client_factory=lambda _: httpx.AsyncClient(
            transport=httpx.MockTransport(transport)
        ),
    )
    code_index = CodeIndexService(github_service=gh_service)
    agent_service = AgentService(
        hindsight_service=hs_service,
        llm_provider=fake_llm,
        code_index_service=code_index,
    )
    pr_service = PullRequestIntelligenceService(
        github_service=gh_service,
        agent_service=agent_service,
    )

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_hindsight_service] = lambda: hs_service
    app.dependency_overrides[get_github_service] = lambda: gh_service
    app.dependency_overrides[get_agent_service] = lambda: agent_service
    app.dependency_overrides[get_pull_request_service] = lambda: pr_service

    return TestClient(app), test_engine, fake_hs, fake_llm, transport


def test_pr_permission_required_fails_cleanly_when_missing(tmp_path: Path) -> None:
    client, engine, _, _, transport = _build_pr_client(
        tmp_path, grant_pr_permission=False
    )
    try:
        with client:
            token_a, _ = _register(client, "alice_pr_noperm@devrecall.local", "alice_noperm")
            proj = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={"name": "No PR Perm Project"},
            ).json()
            auth_url = client.get("/api/github/connect-url", headers=_headers(token_a)).json()[
                "authorize_url"
            ]
            state = parse_qs(urlparse(auth_url).query)["state"][0]
            assert client.get(f"/api/github/callback?code=code_alice&state={state}").status_code == 200
            assert (
                client.post(
                    f"/api/projects/{proj['id']}/github/link",
                    headers=_headers(token_a),
                    json={"installation_id": 501, "github_repo_id": 8801},
                ).status_code
                == 201
            )

            resp = client.get(
                f"/api/projects/{proj['id']}/github/pulls",
                headers=_headers(token_a),
            )
            assert resp.status_code == 403
            assert resp.json()["error"]["code"] == "github_pr_permission_required"
            assert transport.requested_token_permissions == []
    finally:
        engine.dispose()


def test_pr_intelligence_read_only_dual_retrieval_consent_and_isolation(
    tmp_path: Path,
) -> None:
    client, engine, fake_hs, fake_llm, transport = _build_pr_client(
        tmp_path, grant_pr_permission=True
    )
    try:
        with client:
            token_a, user_a_id = _register(client, "alice_pr@devrecall.local", "alice_pr")
            token_b, _ = _register(client, "bob_pr@devrecall.local", "bob_pr")

            proj = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={"name": "Payments Service", "technologies": ["Python"]},
            ).json()
            exp = client.post(
                "/api/experiences",
                headers=_headers(token_a),
                json={
                    "project_id": proj["id"],
                    "title": "Idempotency Key Needed on Retries",
                    "experience_type": "bug",
                    "description": "Retrying without idempotency caused duplicate charges.",
                    "verification_status": "verified",
                },
            ).json()
            bank_id = build_project_bank_id(user_a_id, proj["id"])
            fake_hs.recall_results_by_bank[bank_id] = [
                _recall_item(
                    mem_id="mem-pr-1",
                    text="Retrying payment charges without idempotency caused duplicate billing.",
                    experience_id=exp["id"],
                    score=0.95,
                )
            ]

            auth_url = client.get("/api/github/connect-url", headers=_headers(token_a)).json()[
                "authorize_url"
            ]
            state = parse_qs(urlparse(auth_url).query)["state"][0]
            assert client.get(f"/api/github/callback?code=code_alice&state={state}").status_code == 200
            assert (
                client.post(
                    f"/api/projects/{proj['id']}/github/link",
                    headers=_headers(token_a),
                    json={"installation_id": 501, "github_repo_id": 8801},
                ).status_code
                == 201
            )
            assert (
                client.post(
                    f"/api/projects/{proj['id']}/code-index/sync",
                    headers=_headers(token_a),
                ).status_code
                == 200
            )
            hits = client.get(
                "/api/code-search?q=retry_payment_charge", headers=_headers(token_a)
            ).json()["items"]
            real_chunk_id = hits[0]["chunk_id"]

            # 1. List & inspect PR #42 cleanly, requesting read-only installation permissions.
            pulls_resp = client.get(
                f"/api/projects/{proj['id']}/github/pulls?state=open",
                headers=_headers(token_a),
            )
            assert pulls_resp.status_code == 200
            assert pulls_resp.json()["items"][0]["number"] == 42
            assert transport.requested_token_permissions[-1] == {
                "contents": "read",
                "metadata": "read",
                "pull_requests": "read",
            }

            detail_resp = client.get(
                f"/api/projects/{proj['id']}/github/pulls/42",
                headers=_headers(token_a),
            )
            assert detail_resp.status_code == 200
            detail_body = detail_resp.json()
            assert detail_body["number"] == 42
            # .env patch redacted cleanly by safeguard!
            env_file = next(
                f for f in detail_body["changed_files"] if f["filename"] == ".env"
            )
            assert env_file["patch_preview"] is None
            assert env_file["patch_redacted_reason"] is not None
            assert "SECRET_TOKEN" not in detail_resp.text

            # 2. Analyzing private PR without disclosure consent omits diffs & private code from LLM prompt.
            fake_llm.next_response = {
                "summary": "High-level PR review based on title/memory.",
                "change_focus": ["Webhook retry logic"],
                "historical_risks": [
                    {
                        "title": "Duplicate charge regression risk",
                        "severity": "high",
                        "description": "Prior bug showed duplicate charges when retrying without idempotency.",
                        "related_experience_id": exp["id"],
                        "related_file_path": "src/payments.py",
                    }
                ],
                "suggestions": [],
                "memory_evidence": [
                    {
                        "experience_id": exp["id"],
                        "relevance": "direct_match",
                        "rationale": "Matches retry duplicate-billing lesson.",
                    }
                ],
                "code_evidence": [],
            }
            no_consent = client.post(
                f"/api/projects/{proj['id']}/github/pulls/42/analyze",
                headers=_headers(token_a),
                json={"allow_private_code_llm_disclosure": False},
            )
            assert no_consent.status_code == 200
            assert no_consent.json()["code_retrieval_status"] == "private_consent_required"
            assert no_consent.json()["private_code_consented"] is False
            assert "# retry charge" not in fake_llm.calls[-1]["user_prompt"]
            assert "<retrieved_code" not in fake_llm.calls[-1]["user_prompt"]

            # 3. Consented PR analysis grounds Hindsight memories, indexed code, risks, and drops fake IDs.
            fake_llm.next_response = {
                "summary": "PR updates retry_payment_charge without adding idempotency protection.",
                "change_focus": ["src/payments.py retry handler"],
                "historical_risks": [
                    {
                        "title": "Missing idempotency check",
                        "severity": "high",
                        "description": "Past production bug duplicated charges on retries.",
                        "related_experience_id": exp["id"],
                        "related_file_path": "src/payments.py",
                    }
                ],
                "suggestions": [
                    {
                        "title": "Enforce idempotency key before retry",
                        "suggestion": "Check processed invoice idempotency table before issuing retry.",
                        "rationale": "Backed by past incident and current retry_payment_charge body.",
                        "evidence_type": "dual",
                        "file_path": "src/payments.py",
                        "experience_id": exp["id"],
                        "chunk_id": real_chunk_id,
                    },
                    {
                        "title": "Hallucinated file suggestion",
                        "suggestion": "Fake suggestion",
                        "rationale": "Should have fabricated IDs stripped.",
                        "evidence_type": "dual",
                        "file_path": "nonexistent/fake.py",
                        "experience_id": "fake-exp-id",
                        "chunk_id": "fake-chunk-id",
                    },
                ],
                "memory_evidence": [
                    {
                        "experience_id": exp["id"],
                        "relevance": "direct_match",
                        "rationale": "Directly warns about duplicate charges.",
                    }
                ],
                "code_evidence": [
                    {
                        "chunk_id": real_chunk_id,
                        "relevance": "direct_match",
                        "rationale": "Current retry_payment_charge implementation.",
                    },
                    {
                        "chunk_id": "fake-chunk-id",
                        "relevance": "direct_match",
                        "rationale": "Must be stripped.",
                    },
                ],
            }
            consented = client.post(
                f"/api/projects/{proj['id']}/github/pulls/42/analyze",
                headers=_headers(token_a),
                json={"allow_private_code_llm_disclosure": True},
            )
            assert consented.status_code == 200
            c_body = consented.json()
            assert c_body["code_retrieval_status"] == "ok"
            assert c_body["private_code_consented"] is True
            assert len(c_body["memory_evidence"]) == 1
            assert len(c_body["code_evidence"]) == 1
            assert c_body["code_evidence"][0]["chunk_id"] == real_chunk_id
            assert c_body["historical_risks"][0]["related_experience_id"] == exp["id"]
            assert c_body["suggestions"][0]["evidence_type"] == "dual"
            # Fabricated references stripped from second suggestion!
            assert c_body["suggestions"][1]["experience_id"] is None
            assert c_body["suggestions"][1]["chunk_id"] is None
            assert c_body["suggestions"][1]["file_path"] is None

            # 4. Cross-user isolation: Bob gets 404 on Alice's PR endpoints.
            assert (
                client.get(
                    f"/api/projects/{proj['id']}/github/pulls",
                    headers=_headers(token_b),
                ).status_code
                == 404
            )
            assert (
                client.get(
                    f"/api/projects/{proj['id']}/github/pulls/42",
                    headers=_headers(token_b),
                ).status_code
                == 404
            )
            assert (
                client.post(
                    f"/api/projects/{proj['id']}/github/pulls/42/analyze",
                    headers=_headers(token_b),
                    json={},
                ).status_code
                == 404
            )
    finally:
        engine.dispose()
