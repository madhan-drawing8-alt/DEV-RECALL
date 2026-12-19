"""Tests for Phase 6 (2K.2): Isolated Demo Workspace, Deterministic Seeder, and Cleanup."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_github_service, get_hindsight_service, get_pull_request_service
from app.core.config import (
    Settings,
    get_settings,
    is_demo_db_url,
    is_primary_devrecall_db_url,
    validate_runtime_database_settings,
)
from app.core.security import hash_password
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.models.agent_run import AgentRun
from app.models.code_index import IndexedCodeChunk, IndexedRepositoryFile
from app.models.experience import EngineeringExperience
from app.models.github import GitHubRepositoryLink
from app.models.project import Project
from app.models.user import User
from app.scripts.seed_demo import main as seed_demo_cli_main
from app.services.agent import AgentService
from app.services.demo_fixtures import (
    ALEX_USER_ID,
    DEMO_DEFAULT_PASSWORD,
    DEMO_EXPERIENCE_IDS,
    DEMO_PROJECT_IDS,
    DEMO_RUN_IDS,
    DEMO_USER_IDS,
    PRIYA_USER_ID,
    PROJ_AUTH_ID,
    PROJ_PAYMENTS_ID,
    PROJ_SEARCH_ID,
)
from app.services.demo_seed import (
    cleanup_demo_workspace,
    resolve_safe_demo_database_url,
    seed_demo_workspace,
)
from app.services.github import GitHubService
from app.services.hindsight import HindsightService, build_project_bank_id, is_demo_bank_id
from app.services.llm import OpenAICompatibleLLMProvider
from app.services.pull_request import PullRequestIntelligenceService


class _FakeHindsightClient:
    def __init__(self) -> None:
        self.created_banks: list[str] = []
        self.deleted_banks: list[str] = []
        self.retained: list[tuple[str, str]] = []

    async def acreate_bank(self, **kwargs):
        self.created_banks.append(kwargs["bank_id"])
        return SimpleNamespace(bank_id=kwargs["bank_id"])

    async def adelete_bank(self, bank_id: str):
        self.deleted_banks.append(bank_id)
        return SimpleNamespace(success=True)

    async def aretain(self, **kwargs):
        self.retained.append((kwargs["bank_id"], kwargs["document_id"]))
        return SimpleNamespace(success=True, bank_id=kwargs["bank_id"], items_count=1)

    async def aclose(self):
        return None


def _make_demo_settings(
    db_path: Path,
    *,
    demo_mode: bool = True,
    hindsight_enabled: bool = False,
    allow_hindsight_seeding: bool = False,
) -> Settings:
    return Settings(
        database_url=f"sqlite:///{db_path}",
        demo_database_url=f"sqlite:///{db_path}",
        demo_mode=demo_mode,
        demo_allow_hindsight_seeding=allow_hindsight_seeding,
        demo_bank_prefix="devrecall-demo",
        jwt_secret_key="test-demo-workspace-secret-key-at-least-32-chars",
        hindsight_enabled=hindsight_enabled,
        hindsight_api_key="hs_demo_test_secret_123456" if hindsight_enabled else None,
        hindsight_sync_worker_enabled=False,
        github_enabled=False,
        llm_enabled=False,
    )


def test_demo_database_isolation_guardrails(tmp_path: Path) -> None:
    """Seeder, cleanup, and runtime validation strictly refuse devrecall.db and mismatched modes."""
    assert is_primary_devrecall_db_url("sqlite:///./devrecall.db")
    assert is_demo_db_url("sqlite:///./demo.db")
    assert is_demo_db_url(f"sqlite:///{tmp_path / 'demo_workspace.db'}")
    assert not is_demo_db_url("sqlite:///./production.db")

    with pytest.raises(RuntimeError, match="devrecall.db"):
        resolve_safe_demo_database_url("sqlite:///./devrecall.db")

    with pytest.raises(RuntimeError, match="devrecall.db"):
        seed_demo_workspace(database_url="sqlite:///./devrecall.db")

    with pytest.raises(RuntimeError, match="devrecall.db"):
        cleanup_demo_workspace(database_url="sqlite:///./devrecall.db")

    with pytest.raises(RuntimeError, match="non-demo"):
        cleanup_demo_workspace(database_url=f"sqlite:///{tmp_path / 'custom_real.db'}")

    # Guardrail for app startup mode
    with pytest.raises(RuntimeError, match="DEMO_MODE=true"):
        validate_runtime_database_settings(
            Settings(database_url="sqlite:///./devrecall.db", demo_mode=True)
        )
    with pytest.raises(RuntimeError, match="without DEMO_MODE=true"):
        validate_runtime_database_settings(
            Settings(database_url="sqlite:///./demo.db", demo_mode=False)
        )
    validate_runtime_database_settings(
        Settings(database_url="sqlite:///./demo.db", demo_mode=True)
    )


def test_repeatable_seeding_ownership_states_and_agent_evidence(tmp_path: Path) -> None:
    """Seeding is idempotent across reruns and populates realistic dataset, outcomes, and evidence."""
    demo_db = tmp_path / "demo_repeatable.db"
    db_url = f"sqlite:///{demo_db}"
    settings = _make_demo_settings(demo_db, demo_mode=True, hindsight_enabled=False)

    first = seed_demo_workspace(database_url=db_url, settings=settings)
    second = seed_demo_workspace(database_url=db_url, settings=settings)
    assert first.users_seeded == 2
    assert first.projects_seeded == 3
    assert first.experiences_seeded == 10
    assert first.agent_runs_seeded == 5
    assert first.hindsight_seeded_experiences == 0
    assert second.experiences_seeded == 10

    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    try:
        with SessionLocal() as db:
            # Verify no duplicate rows after double seeding
            assert db.scalar(select(func.count()).select_from(User)) == 2
            assert db.scalar(select(func.count()).select_from(Project)) == 3
            assert db.scalar(select(func.count()).select_from(EngineeringExperience)) == 10
            assert db.scalar(select(func.count()).select_from(AgentRun)) == 5
            assert db.scalar(select(func.count()).select_from(GitHubRepositoryLink)) == 2
            assert db.scalar(select(func.count()).select_from(IndexedRepositoryFile)) == 3
            assert db.scalar(select(func.count()).select_from(IndexedCodeChunk)) == 3
            fts_count = db.execute(text("SELECT COUNT(*) FROM code_chunks_fts")).scalar_one()
            assert fts_count == 3

            alex = db.get(User, ALEX_USER_ID)
            priya = db.get(User, PRIYA_USER_ID)
            assert alex is not None and alex.full_name == "Alex Rivera [Demo]"
            assert priya is not None and priya.full_name == "Priya Nair [Demo]"

            # Verify bank isolation IDs never match real bank pattern
            projects = db.scalars(select(Project)).all()
            for proj in projects:
                assert proj.hindsight_bank_id is not None
                assert is_demo_bank_id(proj.hindsight_bank_id)
                assert proj.hindsight_bank_id != build_project_bank_id(
                    proj.owner_id or "", proj.id
                )

            # Verify experience categories & verification/outcome coverage
            exps = db.scalars(select(EngineeringExperience)).all()
            categories = {e.category for e in exps}
            assert categories == {"implementation", "bug", "decision", "limitation", "solution"}
            verifications = {e.verification_status for e in exps}
            assert verifications == {"verified", "unverified"}
            resolutions_text = "\n".join(e.resolution or "" for e in exps)
            assert "successfully_tested" in resolutions_text
            assert "accepted" in resolutions_text
            assert "modified" in resolutions_text
            assert "rejected" in resolutions_text

            # Verify AgentRun actions, outcomes, and grounded evidence IDs
            runs = db.scalars(select(AgentRun)).all()
            assert {r.recommended_action for r in runs} == {"REUSE", "ADAPT", "CREATE"}
            assert {r.outcome_status for r in runs} == {
                "successfully_tested",
                "modified",
                "accepted",
                "rejected",
            }
            exps_by_id = {e.id: e for e in exps}
            for run in runs:
                for ev in run.evidence_json:
                    exp_id = ev["experience_id"]
                    assert exp_id in exps_by_id
                    ev_proj = db.get(Project, exps_by_id[exp_id].project_id)
                    assert ev_proj is not None and ev_proj.owner_id == run.owner_id
                if run.outcome_experience_id:
                    assert run.outcome_experience_id in exps_by_id
                    out_proj = db.get(Project, exps_by_id[run.outcome_experience_id].project_id)
                    assert out_proj is not None and out_proj.owner_id == run.owner_id
    finally:
        engine.dispose()


def test_demo_workspace_api_login_search_isolation_and_pr_fixtures(tmp_path: Path) -> None:
    """Demo logins, user isolation, keyword/code search, and demo-labelled PR fixtures work offline."""
    demo_db = tmp_path / "demo_api.db"
    db_url = f"sqlite:///{demo_db}"
    demo_settings = _make_demo_settings(demo_db, demo_mode=True, hindsight_enabled=False)
    seed_demo_workspace(database_url=db_url, settings=demo_settings)

    engine = create_engine(db_url, connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _fk(dbapi_conn, _):
        c = dbapi_conn.cursor()
        c.execute("PRAGMA foreign_keys=ON")
        c.close()

    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    hindsight_service = HindsightService(settings=demo_settings)
    github_service = GitHubService(settings=demo_settings)
    llm_provider = OpenAICompatibleLLMProvider(settings=demo_settings)
    agent_service = AgentService(
        llm_provider=llm_provider,
        hindsight_service=hindsight_service,
    )
    pr_service = PullRequestIntelligenceService(
        github_service=github_service,
        agent_service=agent_service,
    )

    app = create_app()

    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: demo_settings
    app.dependency_overrides[get_hindsight_service] = lambda: hindsight_service
    app.dependency_overrides[get_github_service] = lambda: github_service
    app.dependency_overrides[get_pull_request_service] = lambda: pr_service

    client = TestClient(app)
    try:
        health_res = client.get("/api/health")
        assert health_res.status_code == 200
        assert health_res.json()["demo_mode"] is True
        alex_login = client.post(
            "/api/auth/login",
            json={"identifier": "alex.demo@devrecall.local", "password": DEMO_DEFAULT_PASSWORD},
        )
        assert alex_login.status_code == 200
        alex_headers = {"Authorization": f"Bearer {alex_login.json()['access_token']}"}

        priya_login = client.post(
            "/api/auth/login",
            json={"identifier": "priya_nair_demo", "password": DEMO_DEFAULT_PASSWORD},
        )
        assert priya_login.status_code == 200
        priya_headers = {"Authorization": f"Bearer {priya_login.json()['access_token']}"}

        # Alex sees Auth Gateway & Payments Worker; Priya sees Search Service (strict isolation)
        alex_projects = client.get("/api/projects", headers=alex_headers).json()
        priya_projects = client.get("/api/projects", headers=priya_headers).json()
        assert {p["id"] for p in alex_projects["items"]} == {PROJ_AUTH_ID, PROJ_PAYMENTS_ID}
        assert {p["id"] for p in priya_projects["items"]} == {PROJ_SEARCH_ID}
        assert client.get(f"/api/projects/{PROJ_SEARCH_ID}", headers=alex_headers).status_code == 404
        assert client.get(f"/api/projects/{PROJ_AUTH_ID}", headers=priya_headers).status_code == 404

        # Keyword search & FTS5 code search work without external services
        kw_res = client.get("/api/search?q=HMAC", headers=alex_headers)
        assert kw_res.status_code == 200
        assert kw_res.json()["total"] >= 1

        code_res = client.get("/api/code-search?q=verify_hmac_signature", headers=alex_headers)
        assert code_res.status_code == 200
        assert code_res.json()["total"] == 1
        assert code_res.json()["items"][0]["file_path"] == "src/middleware/hmac.py"

        # Agent run history returns seeded runs cleanly
        runs_res = client.get("/api/agent/runs", headers=alex_headers)
        assert runs_res.status_code == 200
        assert runs_res.json()["total"] == 4

        # Demo PR fixtures work in demo_mode and are unmistakably labeled
        pr_list_res = client.get(f"/api/projects/{PROJ_AUTH_ID}/github/pulls", headers=alex_headers)
        assert pr_list_res.status_code == 200
        pr_list_body = pr_list_res.json()
        assert pr_list_body["is_demo_fixture"] is True
        assert pr_list_body["data_source"] == "synthetic_demo_fixture"
        assert "not fetched from the github api" in (pr_list_body["fixture_notice"] or "").lower()
        assert pr_list_body["items"][0]["html_url"] == ""
        assert pr_list_body["items"][0]["is_demo_fixture"] is True

        pr_detail_res = client.get(
            f"/api/projects/{PROJ_AUTH_ID}/github/pulls/101",
            headers=alex_headers,
        )
        assert pr_detail_res.status_code == 200
        assert pr_detail_res.json()["is_demo_fixture"] is True
        assert len(pr_detail_res.json()["changed_files"]) == 2

        # Cross-user PR access still returns 404
        assert (
            client.get(f"/api/projects/{PROJ_AUTH_ID}/github/pulls", headers=priya_headers).status_code
            == 404
        )

        # Non-demo mode NEVER returns synthetic PR fixtures
        prod_mode_settings = _make_demo_settings(demo_db, demo_mode=False, hindsight_enabled=False)
        non_demo_pr_svc = PullRequestIntelligenceService(
            github_service=GitHubService(settings=prod_mode_settings),
            agent_service=agent_service,
        )
        app.dependency_overrides[get_pull_request_service] = lambda: non_demo_pr_svc
        blocked_res = client.get(f"/api/projects/{PROJ_AUTH_ID}/github/pulls", headers=alex_headers)
        assert blocked_res.status_code == 503
    finally:
        engine.dispose()


def test_optional_hindsight_demo_bank_isolation_and_cleanup(tmp_path: Path) -> None:
    """Opt-in Hindsight seeding and cleanup only target devrecall-demo-* banks and deterministic IDs."""
    demo_db = tmp_path / "demo_hs.db"
    db_url = f"sqlite:///{demo_db}"
    fake_hs = _FakeHindsightClient()
    fake_hs.created_banks.append("devrecall-u-real-user-p-real-project")

    # Reject opt-in seeding without explicit confirmation flag/setting
    settings_no_opt = _make_demo_settings(
        demo_db, demo_mode=True, hindsight_enabled=True, allow_hindsight_seeding=False
    )
    hs_svc = HindsightService(settings=settings_no_opt, client_factory=lambda _s: fake_hs)
    with pytest.raises(RuntimeError, match="explicit opt-in"):
        seed_demo_workspace(
            database_url=db_url,
            settings=settings_no_opt,
            seed_hindsight=True,
            hindsight_service=hs_svc,
        )
    assert len(fake_hs.retained) == 0

    # Explicit opt-in seeds ONLY isolated devrecall-demo-* banks
    settings_opt = _make_demo_settings(
        demo_db, demo_mode=True, hindsight_enabled=True, allow_hindsight_seeding=True
    )
    hs_svc_opt = HindsightService(settings=settings_opt, client_factory=lambda _s: fake_hs)
    seed_summary = seed_demo_workspace(
        database_url=db_url,
        settings=settings_opt,
        seed_hindsight=True,
        hindsight_service=hs_svc_opt,
    )
    assert seed_summary.hindsight_seeded_experiences == 10
    assert len(fake_hs.retained) == 10
    for bank_id, _doc_id in fake_hs.retained:
        assert bank_id.startswith("devrecall-demo-u-")
        assert is_demo_bank_id(bank_id)

    # Add an extra non-demo user whose display name happens to contain "[Demo]" and an email with ".demo@"
    # to prove cleanup strictly uses deterministic ID allowlists and NEVER name/email patterns.
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    try:
        Base.metadata.create_all(bind=engine)
        run_migrations(engine)
        with SessionLocal() as db:
            extra_user = User(
                id="real-user-should-survive-001",
                email="real.demo@company.com",
                username="real_user_keep",
                full_name="Non-Demo User [Demo] Survivor",
                role="developer",
                is_active=True,
                password_hash=hash_password("SurvivorPass123!"),
            )
            db.add(extra_user)
            db.flush()
            extra_proj = Project(
                id="real-project-should-survive-001",
                owner_id=extra_user.id,
                name="Survivor Project",
                slug="survivor-project",
                description="Must remain untouched after demo cleanup",
                technologies=["Python"],
            )
            db.add(extra_proj)
            db.flush()
            extra_exp = EngineeringExperience(
                id="real-exp-should-survive-001",
                project_id=extra_proj.id,
                author_id=extra_user.id,
                title="Survivor Lesson",
                category="decision",
                summary="Must never be deleted by demo cleanup",
                tags=["SQLite"],
                verification_status="verified",
            )
            db.add(extra_exp)
            db.commit()

        cleanup_summary = cleanup_demo_workspace(
            database_url=db_url,
            settings=settings_opt,
            cleanup_hindsight=True,
            hindsight_service=hs_svc_opt,
        )
        assert cleanup_summary.users_deleted == len(DEMO_USER_IDS)
        assert cleanup_summary.projects_deleted == len(DEMO_PROJECT_IDS)
        assert cleanup_summary.experiences_deleted == len(DEMO_EXPERIENCE_IDS)
        assert cleanup_summary.runs_deleted == len(DEMO_RUN_IDS)
        assert cleanup_summary.hindsight_banks_deleted == 3

        # Real Hindsight bank MUST remain untouched; only demo banks deleted
        assert "devrecall-u-real-user-p-real-project" not in fake_hs.deleted_banks
        assert all(is_demo_bank_id(bid) for bid in fake_hs.deleted_banks)

        with SessionLocal() as db:
            assert db.get(User, "real-user-should-survive-001") is not None
            assert db.get(Project, "real-project-should-survive-001") is not None
            assert db.get(EngineeringExperience, "real-exp-should-survive-001") is not None
            for uid in DEMO_USER_IDS:
                assert db.get(User, uid) is None
    finally:
        engine.dispose()


def test_seed_demo_cli_safety_and_lifecycle(tmp_path: Path) -> None:
    """CLI refuses devrecall.db and cleanly seeds and cleans an explicit temp demo DB."""
    assert seed_demo_cli_main(["--database-url", "sqlite:///./devrecall.db"]) == 1
    assert seed_demo_cli_main(["--cleanup", "--database-url", "sqlite:///./devrecall.db"]) == 1

    cli_db = tmp_path / "demo_cli.db"
    cli_url = f"sqlite:///{cli_db}"
    assert seed_demo_cli_main(["--database-url", cli_url]) == 0
    assert cli_db.is_file()
    assert seed_demo_cli_main(["--cleanup", "--database-url", cli_url]) == 0
