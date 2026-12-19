"""Repeatable, isolated synthetic demo workspace seeder and cleanup service."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

from sqlalchemy import create_engine, delete, event, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import (
    Settings,
    get_settings,
    is_demo_db_url,
    is_primary_devrecall_db_url,
)
from app.core.security import hash_password
from app.db.base import Base
from app.db.migrations import run_migrations
from app.models.agent_run import AgentRun
from app.models.code_index import IndexedCodeChunk, IndexedRepositoryFile
from app.models.experience import EngineeringExperience
from app.models.github import GitHubRepositoryLink
from app.models.hindsight_sync_job import HindsightSyncJob
from app.models.project import Project
from app.models.user import User
from app.services.demo_fixtures import (
    DEMO_AUTH_REPO_ID,
    DEMO_BASE_TIME,
    DEMO_CHUNK_IDS,
    DEMO_CODE_FIXTURES,
    DEMO_DEFAULT_PASSWORD,
    DEMO_EXPERIENCE_IDS,
    DEMO_EXPERIENCES,
    DEMO_FILE_IDS,
    DEMO_LINK_IDS,
    DEMO_PAYMENTS_REPO_ID,
    DEMO_PROJECT_IDS,
    DEMO_PROJECTS,
    DEMO_RUN_IDS,
    DEMO_USER_IDS,
    DEMO_USERS,
    LINK_AUTH_ID,
    LINK_PAYMENTS_ID,
    PROJ_AUTH_ID,
    PROJ_PAYMENTS_ID,
    ALEX_USER_ID,
    build_demo_agent_runs,
    content_sha256,
)
from app.services.hindsight import (
    HindsightService,
    build_demo_project_bank_id,
    is_demo_bank_id,
)


@dataclass
class DemoSeedSummary:
    """Structured summary returned after seeding the isolated demo database."""

    database_url: str
    users_seeded: int = 0
    projects_seeded: int = 0
    experiences_seeded: int = 0
    agent_runs_seeded: int = 0
    repo_links_seeded: int = 0
    code_chunks_seeded: int = 0
    hindsight_seeded_experiences: int = 0
    hindsight_skipped_reason: str | None = None
    demo_bank_ids: list[str] = field(default_factory=list)


@dataclass
class DemoCleanupSummary:
    """Structured summary returned after cleaning deterministic demo records."""

    database_url: str
    runs_deleted: int = 0
    code_chunks_deleted: int = 0
    files_deleted: int = 0
    repo_links_deleted: int = 0
    experiences_deleted: int = 0
    projects_deleted: int = 0
    users_deleted: int = 0
    sync_jobs_deleted: int = 0
    hindsight_banks_deleted: int = 0
    hindsight_errors: list[str] = field(default_factory=list)


def resolve_safe_demo_database_url(
    database_url: str | None = None,
    *,
    settings: Settings | None = None,
) -> str:
    """Resolve and validate that a target DB URL is an isolated demo SQLite database."""
    resolved_settings = settings or get_settings()
    target_url = (database_url or resolved_settings.demo_database_url).strip()

    if is_primary_devrecall_db_url(target_url):
        raise RuntimeError(
            "Refusing to run demo seeder or cleanup against devrecall.db. "
            "Demo operations are strictly isolated to an explicit demo database (e.g. backend/demo.db)."
        )
    if not is_demo_db_url(target_url):
        raise RuntimeError(
            f"Refusing to run demo operation against non-demo database URL '{target_url}'. "
            "Target SQLite filename must be demo.db or start with 'demo_' / 'demo-'."
        )
    return target_url


def _build_demo_engine(database_url: str) -> Engine:
    engine = create_engine(
        database_url,
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _enable_fk(dbapi_connection: Any, _: Any) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def _demo_bank_ids_for_prefix(prefix: str) -> list[str]:
    return [
        build_demo_project_bank_id(proj.owner_id, proj.id, prefix=prefix)
        for proj in DEMO_PROJECTS
    ]


async def _seed_hindsight_demo_banks(
    db: Session,
    *,
    hindsight_service: HindsightService,
    demo_bank_prefix: str,
) -> int:
    """Opt-in seeding of isolated demo Hindsight banks using deterministic demo IDs only."""
    synced_count = 0
    for proj_spec in DEMO_PROJECTS:
        bank_id = build_demo_project_bank_id(
            proj_spec.owner_id,
            proj_spec.id,
            prefix=demo_bank_prefix,
        )
        if not is_demo_bank_id(bank_id):
            raise RuntimeError(f"Unsafe non-demo Hindsight bank ID rejected: {bank_id}")
        proj = db.get(Project, proj_spec.id)
        if proj is None:
            continue
        proj.hindsight_bank_id = bank_id
        bank_res = await hindsight_service.ensure_project_bank(proj, proj_spec.owner_id)
        if not bank_res.success:
            raise RuntimeError(
                f"Failed to provision demo Hindsight bank '{bank_id}': {bank_res.error}"
            )

    for exp_spec in DEMO_EXPERIENCES:
        exp = db.get(EngineeringExperience, exp_spec.id)
        proj = db.get(Project, exp_spec.project_id)
        if exp is None or proj is None:
            continue
        expected_bank = build_demo_project_bank_id(
            proj.owner_id or "", proj.id, prefix=demo_bank_prefix
        )
        if proj.hindsight_bank_id != expected_bank or not is_demo_bank_id(expected_bank):
            raise RuntimeError(
                f"Refusing to retain demo memory outside isolated demo bank: {proj.hindsight_bank_id}"
            )
        retain_res = await hindsight_service.retain_experience(exp, proj, exp_spec.author_id)
        if not retain_res.success:
            raise RuntimeError(
                f"Failed to retain demo experience '{exp.id}' into '{expected_bank}': {retain_res.error}"
            )
        exp.hindsight_memory_id = retain_res.document_id
        exp.hindsight_synced_at = retain_res.synced_at
        exp.hindsight_sync_status = "synced"
        exp.hindsight_sync_error = None
        db.add(exp)
        synced_count += 1
    db.commit()
    return synced_count


def seed_demo_workspace(
    *,
    database_url: str | None = None,
    settings: Settings | None = None,
    seed_hindsight: bool = False,
    confirm_hindsight: bool = False,
    hindsight_service: HindsightService | None = None,
) -> DemoSeedSummary:
    """Create/update deterministic synthetic demo data inside an isolated demo SQLite DB."""
    resolved_settings = settings or get_settings()
    target_url = resolve_safe_demo_database_url(database_url, settings=resolved_settings)
    bank_prefix = resolved_settings.demo_bank_prefix

    if seed_hindsight and not (
        confirm_hindsight or resolved_settings.demo_allow_hindsight_seeding
    ):
        raise RuntimeError(
            "Hindsight demo seeding is explicit opt-in only. Pass confirm_hindsight=True "
            "(--confirm-hindsight) or set DEMO_ALLOW_HINDSIGHT_SEEDING=true."
        )

    engine = _build_demo_engine(target_url)
    try:
        import app.models  # noqa: F401

        Base.metadata.create_all(bind=engine)
        run_migrations(engine)
        SessionMaker = sessionmaker(
            bind=engine,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )

        with SessionMaker() as db:
            # 1. Deterministic Demo Users
            for user_spec in DEMO_USERS:
                existing_user = db.get(User, user_spec.id)
                if existing_user is None:
                    db.add(
                        User(
                            id=user_spec.id,
                            email=user_spec.email,
                            username=user_spec.username,
                            full_name=user_spec.full_name,
                            role=user_spec.role,
                            is_active=True,
                            password_hash=hash_password(DEMO_DEFAULT_PASSWORD),
                        )
                    )
                else:
                    existing_user.email = user_spec.email
                    existing_user.username = user_spec.username
                    existing_user.full_name = user_spec.full_name
                    existing_user.role = user_spec.role
                    existing_user.is_active = True
                    db.add(existing_user)
            db.flush()

            # 2. Deterministic Demo Projects with isolated demo Hindsight bank IDs
            demo_bank_ids: list[str] = []
            for proj_spec in DEMO_PROJECTS:
                bank_id = build_demo_project_bank_id(
                    proj_spec.owner_id,
                    proj_spec.id,
                    prefix=bank_prefix,
                )
                demo_bank_ids.append(bank_id)
                created_dt = DEMO_BASE_TIME + timedelta(days=proj_spec.created_offset_days)
                existing_proj = db.get(Project, proj_spec.id)
                if existing_proj is None:
                    db.add(
                        Project(
                            id=proj_spec.id,
                            owner_id=proj_spec.owner_id,
                            name=proj_spec.name,
                            slug=proj_spec.slug,
                            description=proj_spec.description,
                            technologies=list(proj_spec.technologies),
                            repository_url=None,
                            status="active",
                            hindsight_bank_id=bank_id,
                            metadata_json={"demo_workspace": True},
                            created_at=created_dt,
                            updated_at=created_dt,
                        )
                    )
                else:
                    existing_proj.owner_id = proj_spec.owner_id
                    existing_proj.name = proj_spec.name
                    existing_proj.slug = proj_spec.slug
                    existing_proj.description = proj_spec.description
                    existing_proj.technologies = list(proj_spec.technologies)
                    existing_proj.repository_url = None
                    existing_proj.hindsight_bank_id = bank_id
                    existing_proj.metadata_json = {"demo_workspace": True}
                    db.add(existing_proj)
            db.flush()

            # 3. Deterministic Engineering Experiences
            for exp_spec in DEMO_EXPERIENCES:
                exp_dt = DEMO_BASE_TIME + timedelta(days=exp_spec.created_offset_days)
                existing_exp = db.get(EngineeringExperience, exp_spec.id)
                if existing_exp is None:
                    db.add(
                        EngineeringExperience(
                            id=exp_spec.id,
                            project_id=exp_spec.project_id,
                            author_id=exp_spec.author_id,
                            title=exp_spec.title,
                            category=exp_spec.category,
                            summary=exp_spec.summary,
                            problem_context=exp_spec.problem_context,
                            implementation_details=exp_spec.implementation_details,
                            tags=list(exp_spec.technologies),
                            verification_status=exp_spec.verification_status,
                            resolution=exp_spec.resolution,
                            source_type=exp_spec.source_type,
                            source_ref=exp_spec.source_ref,
                            hindsight_memory_id=None,
                            hindsight_synced_at=None,
                            hindsight_sync_status="pending",
                            hindsight_sync_error=None,
                            sync_revision=1,
                            metadata_json={"demo_workspace": True},
                            created_at=exp_dt,
                            updated_at=exp_dt,
                        )
                    )
                else:
                    existing_exp.project_id = exp_spec.project_id
                    existing_exp.author_id = exp_spec.author_id
                    existing_exp.title = exp_spec.title
                    existing_exp.category = exp_spec.category
                    existing_exp.summary = exp_spec.summary
                    existing_exp.problem_context = exp_spec.problem_context
                    existing_exp.implementation_details = exp_spec.implementation_details
                    existing_exp.tags = list(exp_spec.technologies)
                    existing_exp.verification_status = exp_spec.verification_status
                    existing_exp.resolution = exp_spec.resolution
                    existing_exp.source_type = exp_spec.source_type
                    existing_exp.source_ref = exp_spec.source_ref
                    existing_exp.metadata_json = {"demo_workspace": True}
                    db.add(existing_exp)
            db.flush()

            # 4. Deterministic Local Demo Repository Links (NO fake GitHub OAuth connections)
            link_specs = (
                (
                    LINK_AUTH_ID,
                    PROJ_AUTH_ID,
                    ALEX_USER_ID,
                    DEMO_AUTH_REPO_ID,
                    "demo-local/auth-gateway",
                    2,
                    2,
                    "demo1111aaaa2222bbbb3333cccc4444dddd0001",
                ),
                (
                    LINK_PAYMENTS_ID,
                    PROJ_PAYMENTS_ID,
                    ALEX_USER_ID,
                    DEMO_PAYMENTS_REPO_ID,
                    "demo-local/payments-worker",
                    1,
                    1,
                    "demo2222aaaa2222bbbb3333cccc4444dddd0002",
                ),
            )
            for (
                link_id,
                proj_id,
                owner_id,
                repo_id,
                full_name,
                files_cnt,
                chunks_cnt,
                sha,
            ) in link_specs:
                existing_link = db.get(GitHubRepositoryLink, link_id)
                if existing_link is None:
                    db.add(
                        GitHubRepositoryLink(
                            id=link_id,
                            project_id=proj_id,
                            owner_id=owner_id,
                            installation_record_id=None,
                            installation_id=0,
                            github_repo_id=repo_id,
                            full_name=full_name,
                            default_branch="main",
                            is_private=False,
                            index_status="indexed",
                            indexed_branch="main",
                            last_indexed_sha=sha,
                            last_indexed_at=DEMO_BASE_TIME + timedelta(days=12),
                            indexed_files_count=files_cnt,
                            indexed_chunks_count=chunks_cnt,
                            skipped_files_count=0,
                            last_error=None,
                        )
                    )
                else:
                    existing_link.full_name = full_name
                    existing_link.index_status = "indexed"
                    existing_link.indexed_files_count = files_cnt
                    existing_link.indexed_chunks_count = chunks_cnt
                    db.add(existing_link)
            db.flush()

            # 5. Deterministic Sample Code Files, Chunks, and FTS5 rows
            for code_spec in DEMO_CODE_FIXTURES:
                existing_file = db.get(IndexedRepositoryFile, code_spec.file_id)
                line_cnt = len(code_spec.content.splitlines())
                if existing_file is None:
                    db.add(
                        IndexedRepositoryFile(
                            id=code_spec.file_id,
                            repository_link_id=code_spec.link_id,
                            project_id=code_spec.project_id,
                            owner_id=code_spec.owner_id,
                            file_path=code_spec.file_path,
                            blob_sha=code_spec.blob_sha,
                            branch=code_spec.branch,
                            commit_sha=code_spec.commit_sha,
                            language=code_spec.language,
                            size_bytes=len(code_spec.content.encode("utf-8")),
                            line_count=line_cnt,
                            chunk_count=1,
                        )
                    )
                existing_chunk = db.get(IndexedCodeChunk, code_spec.chunk_id)
                if existing_chunk is None:
                    db.add(
                        IndexedCodeChunk(
                            id=code_spec.chunk_id,
                            indexed_file_id=code_spec.file_id,
                            repository_link_id=code_spec.link_id,
                            project_id=code_spec.project_id,
                            owner_id=code_spec.owner_id,
                            repository_full_name=code_spec.repository_full_name,
                            branch=code_spec.branch,
                            commit_sha=code_spec.commit_sha,
                            file_path=code_spec.file_path,
                            chunk_index=0,
                            symbol_name=code_spec.symbol_name,
                            chunk_type=code_spec.chunk_type,
                            language=code_spec.language,
                            start_line=code_spec.start_line,
                            end_line=code_spec.end_line,
                            content=code_spec.content,
                            content_hash=content_sha256(code_spec.content),
                        )
                    )
                db.execute(
                    text("DELETE FROM code_chunks_fts WHERE chunk_id = :chunk_id"),
                    {"chunk_id": code_spec.chunk_id},
                )
                db.execute(
                    text(
                        """
                        INSERT INTO code_chunks_fts (
                            chunk_id, owner_id, project_id, file_path, symbol_name, language, content
                        ) VALUES (
                            :chunk_id, :owner_id, :project_id, :file_path, :symbol_name, :language, :content
                        )
                        """
                    ),
                    {
                        "chunk_id": code_spec.chunk_id,
                        "owner_id": code_spec.owner_id,
                        "project_id": code_spec.project_id,
                        "file_path": code_spec.file_path,
                        "symbol_name": code_spec.symbol_name,
                        "language": code_spec.language,
                        "content": code_spec.content,
                    },
                )
            db.flush()

            # 6. Deterministic AgentRuns
            demo_runs = build_demo_agent_runs()
            for run_data in demo_runs:
                run_dt = DEMO_BASE_TIME + timedelta(days=int(run_data["offset_days"]))
                existing_run = db.get(AgentRun, run_data["id"])
                if existing_run is None:
                    db.add(
                        AgentRun(
                            id=run_data["id"],
                            owner_id=run_data["owner_id"],
                            project_id=run_data["project_id"],
                            problem_statement=run_data["problem_statement"],
                            problem_context=run_data["problem_context"],
                            technologies=run_data["technologies"],
                            problem_understanding_json=run_data["problem_understanding_json"],
                            recalled_experience_ids=run_data["recalled_experience_ids"],
                            recall_status=run_data["recall_status"],
                            recall_error=run_data["recall_error"],
                            retrieved_code_chunks_json=run_data["retrieved_code_chunks_json"],
                            code_evidence_json=run_data["code_evidence_json"],
                            code_retrieval_status=run_data["code_retrieval_status"],
                            code_retrieval_notice=run_data["code_retrieval_notice"],
                            private_code_consented=run_data["private_code_consented"],
                            recommended_action=run_data["recommended_action"],
                            recommendation=run_data["recommendation"],
                            reasoning=run_data["reasoning"],
                            risks_and_limitations=run_data["risks_and_limitations"],
                            evidence_json=run_data["evidence_json"],
                            confidence=run_data["confidence"],
                            confidence_reason=run_data["confidence_reason"],
                            llm_provider=run_data["llm_provider"],
                            llm_model=run_data["llm_model"],
                            outcome_status=run_data["outcome_status"],
                            outcome_notes=run_data["outcome_notes"],
                            outcome_recorded_at=run_data["outcome_recorded_at"],
                            outcome_experience_id=run_data["outcome_experience_id"],
                            created_at=run_dt,
                            updated_at=run_dt,
                        )
                    )
                else:
                    existing_run.recommended_action = run_data["recommended_action"]
                    existing_run.recommendation = run_data["recommendation"]
                    existing_run.reasoning = run_data["reasoning"]
                    existing_run.evidence_json = run_data["evidence_json"]
                    existing_run.outcome_status = run_data["outcome_status"]
                    existing_run.outcome_notes = run_data["outcome_notes"]
                    existing_run.outcome_experience_id = run_data["outcome_experience_id"]
                    db.add(existing_run)

            db.commit()

            # 7. Optional Opt-In Hindsight Seeding into Isolated Demo Banks Only
            hindsight_synced = 0
            hindsight_note: str | None = "Skipped (local-only mode; pass --seed-hindsight --confirm-hindsight to opt in)."
            if seed_hindsight:
                svc = hindsight_service or HindsightService(settings=resolved_settings)
                if not svc.is_enabled:
                    raise RuntimeError(
                        "Cannot seed Hindsight demo banks because HINDSIGHT_ENABLED is false."
                    )
                try:
                    hindsight_synced = asyncio.run(
                        _seed_hindsight_demo_banks(
                            db,
                            hindsight_service=svc,
                            demo_bank_prefix=bank_prefix,
                        )
                    )
                    hindsight_note = None
                finally:
                    if hindsight_service is None:
                        asyncio.run(svc.aclose())

        return DemoSeedSummary(
            database_url=target_url,
            users_seeded=len(DEMO_USERS),
            projects_seeded=len(DEMO_PROJECTS),
            experiences_seeded=len(DEMO_EXPERIENCES),
            agent_runs_seeded=len(demo_runs),
            repo_links_seeded=len(link_specs),
            code_chunks_seeded=len(DEMO_CODE_FIXTURES),
            hindsight_seeded_experiences=hindsight_synced,
            hindsight_skipped_reason=hindsight_note,
            demo_bank_ids=demo_bank_ids,
        )
    finally:
        engine.dispose()


def cleanup_demo_workspace(
    *,
    database_url: str | None = None,
    settings: Settings | None = None,
    cleanup_hindsight: bool = False,
    confirm_hindsight: bool = False,
    hindsight_service: HindsightService | None = None,
) -> DemoCleanupSummary:
    """Remove ONLY deterministic demo records from an explicit demo SQLite database."""
    resolved_settings = settings or get_settings()
    target_url = resolve_safe_demo_database_url(database_url, settings=resolved_settings)
    bank_prefix = resolved_settings.demo_bank_prefix
    demo_bank_ids = _demo_bank_ids_for_prefix(bank_prefix)

    if cleanup_hindsight and not (
        confirm_hindsight or resolved_settings.demo_allow_hindsight_seeding
    ):
        raise RuntimeError(
            "Deleting demo Hindsight banks requires explicit confirmation "
            "(--confirm-hindsight or DEMO_ALLOW_HINDSIGHT_SEEDING=true)."
        )

    engine = _build_demo_engine(target_url)
    try:
        import app.models  # noqa: F401

        Base.metadata.create_all(bind=engine)
        run_migrations(engine)
        SessionMaker = sessionmaker(
            bind=engine,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
        )

        with SessionMaker() as db:
            # Remove FTS5 entries matching deterministic demo chunk IDs only.
            chunk_ids_list = sorted(DEMO_CHUNK_IDS)
            if chunk_ids_list:
                placeholders = ", ".join(f":c_{idx}" for idx in range(len(chunk_ids_list)))
                params = {f"c_{idx}": cid for idx, cid in enumerate(chunk_ids_list)}
                db.execute(
                    text(f"DELETE FROM code_chunks_fts WHERE chunk_id IN ({placeholders})"),
                    params,
                )

            sync_jobs_deleted = (
                db.execute(
                    delete(HindsightSyncJob).where(
                        HindsightSyncJob.owner_id.in_(DEMO_USER_IDS)
                        | HindsightSyncJob.project_id.in_(DEMO_PROJECT_IDS)
                        | HindsightSyncJob.experience_id.in_(DEMO_EXPERIENCE_IDS)
                        | HindsightSyncJob.bank_id.in_(demo_bank_ids)
                    )
                ).rowcount
                or 0
            )
            runs_deleted = (
                db.execute(delete(AgentRun).where(AgentRun.id.in_(DEMO_RUN_IDS))).rowcount
                or 0
            )
            code_chunks_deleted = (
                db.execute(
                    delete(IndexedCodeChunk).where(
                        IndexedCodeChunk.id.in_(DEMO_CHUNK_IDS)
                    )
                ).rowcount
                or 0
            )
            files_deleted = (
                db.execute(
                    delete(IndexedRepositoryFile).where(
                        IndexedRepositoryFile.id.in_(DEMO_FILE_IDS)
                    )
                ).rowcount
                or 0
            )
            repo_links_deleted = (
                db.execute(
                    delete(GitHubRepositoryLink).where(
                        GitHubRepositoryLink.id.in_(DEMO_LINK_IDS)
                    )
                ).rowcount
                or 0
            )
            experiences_deleted = (
                db.execute(
                    delete(EngineeringExperience).where(
                        EngineeringExperience.id.in_(DEMO_EXPERIENCE_IDS)
                    )
                ).rowcount
                or 0
            )
            projects_deleted = (
                db.execute(
                    delete(Project).where(Project.id.in_(DEMO_PROJECT_IDS))
                ).rowcount
                or 0
            )
            users_deleted = (
                db.execute(delete(User).where(User.id.in_(DEMO_USER_IDS))).rowcount or 0
            )
            db.commit()

        banks_deleted = 0
        hindsight_errors: list[str] = []
        if cleanup_hindsight:
            svc = hindsight_service or HindsightService(settings=resolved_settings)
            if not svc.is_enabled:
                raise RuntimeError(
                    "Cannot clean demo Hindsight banks because HINDSIGHT_ENABLED is false."
                )

            async def _delete_demo_banks() -> None:
                nonlocal banks_deleted
                for bank_id in demo_bank_ids:
                    if not is_demo_bank_id(bank_id):
                        raise RuntimeError(f"Refusing to delete non-demo bank: {bank_id}")
                    res = await svc.delete_project_bank(bank_id)
                    if res.success:
                        banks_deleted += 1
                    else:
                        hindsight_errors.append(res.error or f"Failed deleting {bank_id}")

            try:
                asyncio.run(_delete_demo_banks())
            finally:
                if hindsight_service is None:
                    asyncio.run(svc.aclose())

        return DemoCleanupSummary(
            database_url=target_url,
            runs_deleted=runs_deleted,
            code_chunks_deleted=code_chunks_deleted,
            files_deleted=files_deleted,
            repo_links_deleted=repo_links_deleted,
            experiences_deleted=experiences_deleted,
            projects_deleted=projects_deleted,
            users_deleted=users_deleted,
            sync_jobs_deleted=sync_jobs_deleted,
            hindsight_banks_deleted=banks_deleted,
            hindsight_errors=hindsight_errors,
        )
    finally:
        engine.dispose()
