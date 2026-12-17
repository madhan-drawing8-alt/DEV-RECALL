"""Mocked route integration tests for Phase 4 AI Engineering Agent & Outcome Learning."""

from pathlib import Path
from types import SimpleNamespace
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_agent_service, get_hindsight_service
from app.core.config import Settings
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.services.agent import AgentService
from app.services.hindsight import HindsightService
from app.services.llm import LLMCompletionResult, LLMHealthStatus


class FakeHindsightDocumentsApi:
    def __init__(self) -> None:
        self.deleted: list[tuple[str, str]] = []

    async def delete_document(self, *, bank_id: str, document_id: str) -> Any:
        self.deleted.append((bank_id, document_id))
        return SimpleNamespace(success=True, message="deleted", document_id=document_id)


class FakeHindsightMonitoringApi:
    async def get_readiness(self) -> dict[str, str]:
        return {"status": "healthy", "database": "connected"}


class FakeHindsightClient:
    def __init__(self) -> None:
        self.documents = FakeHindsightDocumentsApi()
        self.monitoring = FakeHindsightMonitoringApi()
        self.recall_results_by_bank: dict[str, list[Any]] = {}
        self.version_error: Exception | None = None
        self.bank_error: Exception | None = None
        self.retain_error: Exception | None = None
        self.recall_error: Exception | None = None

    async def aget_version(self) -> Any:
        if self.version_error is not None:
            raise self.version_error
        return SimpleNamespace(api_version="1.3.0")

    async def acreate_bank(self, **kwargs: Any) -> Any:
        if self.bank_error is not None:
            raise self.bank_error
        return SimpleNamespace(bank_id=kwargs["bank_id"])

    async def adelete_bank(self, bank_id: str) -> Any:
        return SimpleNamespace(success=True)

    async def aretain(self, **kwargs: Any) -> Any:
        if self.retain_error is not None:
            raise self.retain_error
        return SimpleNamespace(success=True, bank_id=kwargs["bank_id"], items_count=1)

    async def arecall(self, **kwargs: Any) -> Any:
        if self.recall_error is not None:
            raise self.recall_error
        return SimpleNamespace(
            results=self.recall_results_by_bank.get(kwargs["bank_id"], [])
        )

    async def aclose(self) -> None:
        return None


def _recall_item(
    *,
    mem_id: str,
    text: str,
    experience_id: str,
    score: float,
) -> Any:
    return SimpleNamespace(
        id=mem_id,
        text=text,
        document_id=f"exp-{experience_id}",
        metadata={"experience_id": experience_id},
        type="experience",
        context=None,
        tags=[],
        scores=SimpleNamespace(combined=score),
    )


class FakeLLMProvider:
    """Deterministic in-memory mock LLM provider for FastAPI route tests."""

    def __init__(
        self,
        *,
        enabled: bool = True,
        configured: bool = True,
        provider: str = "groq",
        model: str = "llama-3.3-70b-versatile",
    ) -> None:
        self.enabled = enabled
        self.configured = configured
        self.provider = provider
        self.model = model
        self.calls: list[dict[str, str]] = []
        self.next_response: dict[str, Any] | None = None
        self.fail_error: str | None = None

    @property
    def is_enabled(self) -> bool:
        return self.enabled

    @property
    def is_configured(self) -> bool:
        return self.enabled and self.configured

    @property
    def provider_name(self) -> str:
        return self.provider

    @property
    def model_name(self) -> str:
        return self.model

    def get_status(self) -> LLMHealthStatus:
        missing: list[str] = []
        if not self.enabled:
            missing.append("LLM_ENABLED=true")
        if not self.configured:
            missing.append("LLM_API_KEY")
        status_val = (
            "disabled"
            if not self.enabled
            else ("unconfigured" if missing else "ready")
        )
        return LLMHealthStatus(
            enabled=self.enabled,
            configured=not missing,
            provider=self.provider,
            model=self.model,
            status=status_val,  # type: ignore[arg-type]
            missing_config=missing,
        )

    async def acomplete_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        temperature: float | None = None,
        max_tokens: int | None = None,
    ) -> LLMCompletionResult:
        self.calls.append({"system_prompt": system_prompt, "user_prompt": user_prompt})
        if not self.is_configured:
            return LLMCompletionResult(
                success=False,
                provider=self.provider,
                model=self.model,
                error="Missing LLM_API_KEY",
                unconfigured=True,
            )
        if self.fail_error:
            return LLMCompletionResult(
                success=False,
                provider=self.provider,
                model=self.model,
                error=self.fail_error,
            )
        return LLMCompletionResult(
            success=True,
            parsed_json=dict(self.next_response or {}),
            provider=self.provider,
            model=self.model,
        )

    async def aclose(self) -> None:
        return None


def _build_client(
    tmp_path: Path,
    fake_hs: FakeHindsightClient,
    fake_llm: FakeLLMProvider,
) -> tuple[TestClient, Engine]:
    db_file = tmp_path / "phase4_agent.db"
    test_engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(test_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection: Any, _: Any) -> None:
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

    hindsight_service = HindsightService(
        settings=Settings(
            _env_file=None,
            hindsight_enabled=True,
            hindsight_base_url="https://api.hindsight.vectorize.io",
            hindsight_api_key="test-hindsight-key",
        ),
        client_factory=lambda _: fake_hs,
    )
    agent_service = AgentService(
        hindsight_service=hindsight_service,
        llm_provider=fake_llm,
    )

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_hindsight_service] = lambda: hindsight_service
    app.dependency_overrides[get_agent_service] = lambda: agent_service

    return TestClient(app), test_engine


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
    body = resp.json()
    return body["access_token"], body["user"]["id"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_agent_endpoints_require_auth_and_report_unconfigured_llm(
    tmp_path: Path,
) -> None:
    fake_hs = FakeHindsightClient()
    fake_llm = FakeLLMProvider(enabled=True, configured=False)
    client, engine = _build_client(tmp_path, fake_hs, fake_llm)

    try:
        with client:
            assert client.get("/api/agent/status").status_code == 401
            assert (
                client.post(
                    "/api/agent/analyze",
                    json={"problem_statement": "How should we cache responses?"},
                ).status_code
                == 401
            )

            token, _ = _register(client, "agent_unconf@devrecall.local", "agent_unconf")
            status_resp = client.get("/api/agent/status", headers=_headers(token))
            assert status_resp.status_code == 200
            status_body = status_resp.json()
            assert status_body["llm_status"] == "unconfigured"
            assert "LLM_API_KEY" in status_body["missing_config"]
            assert status_body["hindsight_status"] == "connected"

            # Analyzing without configured LLM must fail explicitly, never fabricating responses.
            analyze_resp = client.post(
                "/api/agent/analyze",
                headers=_headers(token),
                json={"problem_statement": "Need idempotent webhook retries in FastAPI."},
            )
            assert analyze_resp.status_code == 503
            assert analyze_resp.json()["error"]["code"] == "llm_not_configured"
            assert fake_llm.calls == []
    finally:
        engine.dispose()


def test_agent_analyze_isolation_grounding_and_outcome_learning(
    tmp_path: Path,
) -> None:
    fake_hs = FakeHindsightClient()
    fake_llm = FakeLLMProvider(enabled=True, configured=True)
    client, engine = _build_client(tmp_path, fake_hs, fake_llm)

    try:
        with client:
            token_a, _ = _register(client, "alice_agent@devrecall.local", "alice_agent")
            token_b, _ = _register(client, "bob_agent@devrecall.local", "bob_agent")

            proj_a = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={
                    "name": "Payment Gateway",
                    "description": "Webhook ingestion and retry worker",
                    "technologies": ["FastAPI", "SQLite"],
                },
            ).json()

            proj_b = client.post(
                "/api/projects",
                headers=_headers(token_b),
                json={
                    "name": "Bob Private Service",
                    "description": "Private billing service",
                    "technologies": ["Python"],
                },
            ).json()

            exp_a = client.post(
                "/api/experiences",
                headers=_headers(token_a),
                json={
                    "project_id": proj_a["id"],
                    "title": "Idempotency-Key SQLite Unique Constraint Pattern",
                    "experience_type": "solution",
                    "description": "Persist webhook idempotency key before side effects.",
                    "problem_context": "Duplicate webhook deliveries caused double charges.",
                    "implementation_details": "Unique index on webhook_events(idempotency_key).",
                    "technologies": ["FastAPI", "SQLite"],
                    "verification_status": "verified",
                    "resolution": "Zero duplicate charges across 50k webhook deliveries.",
                },
            ).json()

            exp_b = client.post(
                "/api/experiences",
                headers=_headers(token_b),
                json={
                    "project_id": proj_b["id"],
                    "title": "Bob Confidential Secret Rotation",
                    "experience_type": "decision",
                    "description": "Confidential rotation strategy belonging only to Bob.",
                    "technologies": ["Python"],
                },
            ).json()

            # Simulate Hindsight returning Alice's experience plus a cross-user ID.
            alice_bank = proj_a["hindsight_bank_id"]
            fake_hs.recall_results_by_bank[alice_bank] = [
                _recall_item(
                    mem_id="mem-alice-1",
                    text="Unique index on webhook_events(idempotency_key)",
                    experience_id=exp_a["id"],
                    score=0.94,
                ),
                _recall_item(
                    mem_id="mem-bob-leak",
                    text="Should NEVER reach Alice's prompt or response",
                    experience_id=exp_b["id"],
                    score=0.99,
                ),
            ]

            fake_llm.next_response = {
                "problem_understanding": {
                    "summary": "Prevent duplicate payment event processing under webhook retries.",
                    "core_goal": "Guarantee idempotent event handling in SQLite.",
                    "key_constraints": ["Must survive worker restarts", "SQLite backend"],
                },
                "recommended_action": "ADAPT",
                "recommendation": "Adapt the existing SQLite unique-constraint idempotency table for refund webhooks.",
                "reasoning": "Alice already verified unique idempotency keys for payment webhooks.",
                "risks_and_limitations": ["Check SQLite write-lock contention under burst traffic."],
                "evidence": [
                    {
                        "experience_id": exp_a["id"],
                        "relevance": "direct_match",
                        "rationale": "Verified unique-key pattern in Payment Gateway.",
                    },
                    {
                        "experience_id": exp_b["id"],
                        "relevance": "direct_match",
                        "rationale": "Must be stripped because Alice does not own Bob's record.",
                    },
                    {
                        "experience_id": "nonexistent-memory-id",
                        "relevance": "partial_match",
                        "rationale": "Hallucinated ID must be stripped.",
                    },
                ],
                "confidence": "high",
                "confidence_reason": "Verified prior solution exists in the same project.",
            }

            analyze_resp = client.post(
                "/api/agent/analyze",
                headers=_headers(token_a),
                json={
                    "project_id": proj_a["id"],
                    "problem_statement": "How should we handle retried refund webhooks without duplicate refunds?",
                    "problem_context": "Using FastAPI endpoints backed by SQLite.",
                    "technologies": ["FastAPI", "SQLite"],
                },
            )
            assert analyze_resp.status_code == 200
            run = analyze_resp.json()
            assert run["recommended_action"] == "ADAPT"
            assert run["no_relevant_memories"] is False
            assert run["recall_status"] == "ok"
            assert run["confidence"] == "high"
            assert run["outcome_status"] == "pending"

            # Verify SQLite ownership hydration filtered Bob's experience BEFORE prompt and response.
            assert [item["experience"]["id"] for item in run["recalled_experiences"]] == [
                exp_a["id"]
            ]
            assert [ev["experience_id"] for ev in run["evidence"]] == [exp_a["id"]]
            assert exp_b["title"] not in fake_llm.calls[-1]["user_prompt"]

            # Verify cross-user isolation on run endpoints and project scoping.
            assert (
                client.post(
                    "/api/agent/analyze",
                    headers=_headers(token_b),
                    json={
                        "project_id": proj_a["id"],
                        "problem_statement": "Try reading Alice project.",
                    },
                ).status_code
                == 404
            )
            assert (
                client.get(
                    f"/api/agent/runs/{run['id']}", headers=_headers(token_b)
                ).status_code
                == 404
            )
            assert (
                client.post(
                    f"/api/agent/runs/{run['id']}/outcome",
                    headers=_headers(token_b),
                    json={"outcome_status": "accepted"},
                ).status_code
                == 404
            )

            # Record outcome: "accepted" -> creates unverified decision experience in SQLite & syncs to Hindsight.
            accepted_resp = client.post(
                f"/api/agent/runs/{run['id']}/outcome",
                headers=_headers(token_a),
                json={
                    "outcome_status": "accepted",
                    "outcome_notes": "Implemented refund_idempotency unique index in staging; pending load test.",
                    "save_to_memory": True,
                },
            )
            assert accepted_resp.status_code == 200
            accepted_run = accepted_resp.json()
            assert accepted_run["outcome_status"] == "accepted"
            assert accepted_run["outcome_experience"] is not None
            assert accepted_run["outcome_experience"]["verification_status"] == "unverified"
            assert accepted_run["outcome_experience"]["hindsight_sync_status"] == "synced"
            created_exp_id = accepted_run["outcome_experience"]["id"]

            # Update outcome to "successfully_tested" targeting that created experience -> marks verified & resyncs.
            verified_resp = client.post(
                f"/api/agent/runs/{run['id']}/outcome",
                headers=_headers(token_a),
                json={
                    "outcome_status": "successfully_tested",
                    "outcome_notes": "Load test passed with 200 concurrent retries and zero duplicate refunds.",
                    "target_experience_id": created_exp_id,
                },
            )
            assert verified_resp.status_code == 200
            verified_run = verified_resp.json()
            assert verified_run["outcome_status"] == "successfully_tested"
            assert verified_run["outcome_experience"]["verification_status"] == "verified"
            assert verified_run["outcome_experience"]["hindsight_sync_status"] == "synced"
            assert "Load test passed" in verified_run["outcome_experience"]["resolution"]

            # History endpoint returns Alice's run with hydrated memories & outcome experience.
            runs_list = client.get("/api/agent/runs", headers=_headers(token_a))
            assert runs_list.status_code == 200
            assert runs_list.json()["total"] == 1
            assert client.get("/api/agent/runs", headers=_headers(token_b)).json()["total"] == 0
    finally:
        engine.dispose()


def test_agent_handles_no_memories_and_hindsight_outage_resilience(
    tmp_path: Path,
) -> None:
    fake_hs = FakeHindsightClient()
    fake_llm = FakeLLMProvider(enabled=True, configured=True)
    client, engine = _build_client(tmp_path, fake_hs, fake_llm)

    try:
        with client:
            token, _ = _register(client, "nomem@devrecall.local", "nomem")
            project = client.post(
                "/api/projects",
                headers=_headers(token),
                json={"name": "Fresh Service", "description": "Brand new microservice"},
            ).json()

            # Simulate Hindsight outage during recall; LLM still produces a grounded CREATE analysis.
            fake_hs.recall_error = RuntimeError("Hindsight connection timeout")
            fake_hs.version_error = RuntimeError("Hindsight connection timeout")
            fake_llm.next_response = {
                "problem_understanding": {
                    "summary": "Design health probe retry backoff.",
                    "core_goal": "Avoid cascading retries.",
                    "key_constraints": [],
                },
                "recommended_action": "ADAPT",  # Should be downgraded to CREATE by backend guardrail.
                "recommendation": "Implement capped exponential backoff with jitter.",
                "reasoning": "Standard resilience pattern.",
                "risks_and_limitations": [],
                "evidence": [],
                "confidence": "medium",
                "confidence_reason": "Should become none when 0 memories retrieved.",
            }

            analyze_resp = client.post(
                "/api/agent/analyze",
                headers=_headers(token),
                json={
                    "project_id": project["id"],
                    "problem_statement": "How should we design retry backoff for downstream health probes?",
                },
            )
            assert analyze_resp.status_code == 200
            run = analyze_resp.json()
            assert run["no_relevant_memories"] is True
            assert run["recall_status"] == "unavailable"
            assert run["recommended_action"] == "CREATE"
            assert run["confidence"] == "none"
            assert run["evidence"] == []
            assert any("unavailable" in item.lower() for item in run["risks_and_limitations"])

            # Recording outcome during Hindsight outage still persists SQLite run + experience cleanly.
            fake_hs.bank_error = RuntimeError("Hindsight outage during outcome save")
            outcome_resp = client.post(
                f"/api/agent/runs/{run['id']}/outcome",
                headers=_headers(token),
                json={
                    "outcome_status": "rejected",
                    "outcome_notes": "Team chose circuit breaker instead of backoff retries.",
                    "save_to_memory": True,
                },
            )
            assert outcome_resp.status_code == 200
            out_body = outcome_resp.json()
            assert out_body["outcome_status"] == "rejected"
            assert out_body["outcome_experience"]["verification_status"] == "unverified"
            assert out_body["outcome_experience"]["hindsight_sync_status"] == "failed"
    finally:
        engine.dispose()
