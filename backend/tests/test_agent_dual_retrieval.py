"""Tests for Milestone 5 AI Agent Dual Retrieval (Hindsight + SQLite FTS5 code index)."""

from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_agent_service, get_github_service, get_hindsight_service
from app.core.config import Settings
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.services.agent import AgentService
from app.services.code_index import CodeIndexService
from app.services.github import GitHubService
from app.services.hindsight import HindsightService, build_project_bank_id
from tests.test_agent_routes import FakeHindsightClient, FakeLLMProvider, _recall_item
from tests.test_code_index import FakeIndexGitHubTransport
from tests.test_github_routes import _generate_priv_pem, _headers, _register


def _build_dual_retrieval_client(
    tmp_path: Path,
) -> tuple[TestClient, Engine, FakeHindsightClient, FakeLLMProvider]:
    db_file = tmp_path / "dual_retrieval.db"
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
    transport = FakeIndexGitHubTransport()
    gh_service = GitHubService(
        settings=gh_settings,
        http_client_factory=lambda _: httpx.AsyncClient(
            transport=httpx.MockTransport(transport)
        ),
    )
    code_index_service = CodeIndexService(github_service=gh_service)
    agent_service = AgentService(
        hindsight_service=hs_service,
        llm_provider=fake_llm,
        code_index_service=code_index_service,
    )

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_hindsight_service] = lambda: hs_service
    app.dependency_overrides[get_github_service] = lambda: gh_service
    app.dependency_overrides[get_agent_service] = lambda: agent_service

    return TestClient(app), test_engine, fake_hs, fake_llm


def test_agent_dual_retrieval_consent_grounding_and_isolation(tmp_path: Path) -> None:
    client, engine, fake_hs, fake_llm = _build_dual_retrieval_client(tmp_path)

    try:
        with client:
            token_a, user_a_id = _register(client, "alice_dual@devrecall.local", "alice_dual")
            token_b, _ = _register(client, "bob_dual@devrecall.local", "bob_dual")

            proj_a = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={"name": "Payments Service", "technologies": ["Python", "TypeScript"]},
            ).json()

            # Create a synced Hindsight experience for Alice.
            exp_a = client.post(
                "/api/experiences",
                headers=_headers(token_a),
                json={
                    "project_id": proj_a["id"],
                    "title": "Payment Webhook Retry Policy",
                    "experience_type": "solution",
                    "description": "Use idempotency keys before retrying charge webhooks.",
                    "technologies": ["Python"],
                    "verification_status": "verified",
                },
            ).json()
            bank_id = build_project_bank_id(user_a_id, proj_a["id"])
            fake_hs.recall_results_by_bank[bank_id] = [
                _recall_item(
                    mem_id="mem-dual-1",
                    text="Verified idempotency retry policy for payment webhooks.",
                    experience_id=exp_a["id"],
                    score=0.92,
                )
            ]

            # Connect Alice's GitHub, link private repo, and index it.
            auth_url = client.get("/api/github/connect-url", headers=_headers(token_a)).json()[
                "authorize_url"
            ]
            state = parse_qs(urlparse(auth_url).query)["state"][0]
            assert (
                client.get(f"/api/github/callback?code=code_alice&state={state}").status_code
                == 200
            )
            assert (
                client.post(
                    f"/api/projects/{proj_a['id']}/github/link",
                    headers=_headers(token_a),
                    json={"installation_id": 501, "github_repo_id": 8801},
                ).status_code
                == 201
            )
            assert (
                client.post(
                    f"/api/projects/{proj_a['id']}/code-index/sync",
                    headers=_headers(token_a),
                ).status_code
                == 200
            )

            # 1. Requesting code context on a PRIVATE repo WITHOUT explicit consent blocks LLM leakage.
            fake_llm.next_response = {
                "problem_understanding": {
                    "summary": "Check webhook retry handling.",
                    "core_goal": "Ensure safe webhook retries.",
                    "key_constraints": ["Idempotency"],
                },
                "recommended_action": "REUSE",
                "recommendation": "Reuse the verified webhook retry policy.",
                "reasoning": "Supported by verified Hindsight memory.",
                "risks_and_limitations": [],
                "evidence": [
                    {
                        "experience_id": exp_a["id"],
                        "relevance": "direct_match",
                        "rationale": "Verified payment retry memory.",
                    }
                ],
                "code_evidence": [],
                "confidence": "high",
                "confidence_reason": "Verified Hindsight solution matched.",
            }
            no_consent = client.post(
                "/api/agent/analyze",
                headers=_headers(token_a),
                json={
                    "project_id": proj_a["id"],
                    "problem_statement": "How should retry_payment_charge handle payment webhook failures?",
                    "include_code_context": True,
                    "allow_private_code_llm_disclosure": False,
                },
            )
            assert no_consent.status_code == 200
            nc_body = no_consent.json()
            assert nc_body["code_retrieval_status"] == "private_consent_required"
            assert nc_body["retrieved_code_chunks"] == []
            assert nc_body["code_evidence"] == []
            assert nc_body["private_code_consented"] is False
            assert "<retrieved_code" not in fake_llm.calls[-1]["user_prompt"]
            assert "retry_payment_charge(invoice_id" not in fake_llm.calls[-1]["user_prompt"]

            # 2. Look up real chunk_id via /api/code-search, then run WITH explicit consent.
            hits = client.get(
                "/api/code-search?q=retry_payment_charge",
                headers=_headers(token_a),
            ).json()["items"]
            real_chunk_id = hits[0]["chunk_id"]

            fake_llm.next_response = {
                "problem_understanding": {
                    "summary": "Review retry_payment_charge against prior webhook solution.",
                    "core_goal": "Align current retry handler with verified idempotency decision.",
                    "key_constraints": ["Preserve existing signature checks"],
                },
                "recommended_action": "ADAPT",
                "recommendation": "Adapt retry_payment_charge in src/payments.py using verified idempotency policy.",
                "reasoning": "Historical Hindsight memory recommends idempotency keys, while src/payments.py currently checks only invoice_id prefix.",
                "risks_and_limitations": ["Requires manual code review before editing."],
                "evidence": [
                    {
                        "experience_id": exp_a["id"],
                        "relevance": "direct_match",
                        "rationale": "Defines verified idempotency rule.",
                    }
                ],
                "code_evidence": [
                    {
                        "chunk_id": real_chunk_id,
                        "relevance": "direct_match",
                        "rationale": "Shows current retry_payment_charge implementation.",
                    },
                    {
                        "chunk_id": "fabricated-chunk-id-999",
                        "relevance": "direct_match",
                        "rationale": "Should be stripped by backend grounding.",
                    },
                ],
                "confidence": "high",
                "confidence_reason": "Both Hindsight memory and indexed source code grounded.",
            }
            consented = client.post(
                "/api/agent/analyze",
                headers=_headers(token_a),
                json={
                    "project_id": proj_a["id"],
                    "problem_statement": "How should retry_payment_charge handle payment webhook failures?",
                    "include_code_context": True,
                    "allow_private_code_llm_disclosure": True,
                },
            )
            assert consented.status_code == 200
            c_body = consented.json()
            assert c_body["code_retrieval_status"] == "ok"
            assert c_body["private_code_consented"] is True
            assert len(c_body["retrieved_code_chunks"]) >= 1
            assert len(c_body["evidence"]) == 1
            assert c_body["evidence"][0]["experience_id"] == exp_a["id"]
            assert len(c_body["code_evidence"]) == 1
            assert c_body["code_evidence"][0]["chunk_id"] == real_chunk_id
            assert c_body["code_evidence"][0]["file_path"] == "src/payments.py"
            assert "<retrieved_memory " in fake_llm.calls[-1]["user_prompt"]
            assert "<retrieved_code " in fake_llm.calls[-1]["user_prompt"]

            # Persisted run retrieval + outcome learning still work together.
            fetched_run = client.get(
                f"/api/agent/runs/{c_body['id']}", headers=_headers(token_a)
            )
            assert fetched_run.status_code == 200
            assert len(fetched_run.json()["code_evidence"]) == 1
            outcome_resp = client.post(
                f"/api/agent/runs/{c_body['id']}/outcome",
                headers=_headers(token_a),
                json={
                    "outcome_status": "successfully_tested",
                    "outcome_notes": "Added idempotency check cleanly.",
                    "save_to_memory": True,
                    "project_id": proj_a["id"],
                },
            )
            assert outcome_resp.status_code == 200
            assert outcome_resp.json()["outcome_status"] == "successfully_tested"
            assert outcome_resp.json()["outcome_experience"] is not None

            # 3. Cross-user isolation: Bob gets zero memories & zero code chunks from Alice.
            fake_llm.next_response = {
                "problem_understanding": {
                    "summary": "Bob problem",
                    "core_goal": "Check isolation",
                    "key_constraints": [],
                },
                "recommended_action": "REUSE",
                "recommendation": "Attempt reuse",
                "reasoning": "Should be forced to CREATE.",
                "risks_and_limitations": [],
                "evidence": [{"experience_id": exp_a["id"], "relevance": "direct_match", "rationale": "hack"}],
                "code_evidence": [{"chunk_id": real_chunk_id, "relevance": "direct_match", "rationale": "hack"}],
                "confidence": "high",
                "confidence_reason": "hack",
            }
            bob_run = client.post(
                "/api/agent/analyze",
                headers=_headers(token_b),
                json={
                    "problem_statement": "How does retry_payment_charge work?",
                    "include_code_context": True,
                    "allow_private_code_llm_disclosure": True,
                },
            )
            assert bob_run.status_code == 200
            b_body = bob_run.json()
            assert b_body["code_retrieval_status"] == "no_matches"
            assert b_body["evidence"] == []
            assert b_body["code_evidence"] == []
            assert b_body["recommended_action"] == "CREATE"
            assert b_body["confidence"] == "none"
    finally:
        engine.dispose()
