"""Safe, idempotent SQLite schema migrations preserving existing data."""

from datetime import datetime, timezone

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection, Engine


def _column_exists(conn: Connection, table_name: str, column_name: str) -> bool:
    inspector = inspect(conn)
    if not inspector.has_table(table_name):
        return False
    columns = {col["name"] for col in inspector.get_columns(table_name)}
    return column_name in columns


def _add_column_if_missing(
    conn: Connection,
    table_name: str,
    column_name: str,
    column_ddl: str,
) -> None:
    if not _column_exists(conn, table_name, column_name):
        conn.execute(
            text(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_ddl}")
        )


def _create_index_if_table_exists(
    conn: Connection,
    table_name: str,
    index_name: str,
    columns_sql: str,
    *,
    unique: bool = False,
) -> None:
    inspector = inspect(conn)
    if inspector.has_table(table_name):
        unique_kw = "UNIQUE " if unique else ""
        conn.execute(
            text(
                f"CREATE {unique_kw}INDEX IF NOT EXISTS {index_name} "
                f"ON {table_name} ({columns_sql})"
            )
        )


def run_migrations(engine: Engine) -> None:
    """Apply incremental schema migrations safely without dropping existing data."""
    migrations = [
        (
            "0001_add_user_password_hash",
            lambda conn: _add_column_if_missing(
                conn, "users", "password_hash", "VARCHAR(255)"
            ),
        ),
        (
            "0002_add_project_technologies",
            lambda conn: _add_column_if_missing(
                conn, "projects", "technologies", "JSON"
            ),
        ),
        (
            "0003_add_experience_implementation_details",
            lambda conn: _add_column_if_missing(
                conn, "engineering_experiences", "implementation_details", "TEXT"
            ),
        ),
        (
            "0004_ensure_auth_sessions_user_index",
            lambda conn: conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_auth_sessions_user_id "
                    "ON auth_sessions (user_id)"
                )
            ),
        ),
        (
            "0005_add_experience_hindsight_sync_status",
            lambda conn: _add_column_if_missing(
                conn,
                "engineering_experiences",
                "hindsight_sync_status",
                "VARCHAR(32) NOT NULL DEFAULT 'pending'",
            ),
        ),
        (
            "0006_add_experience_hindsight_sync_error",
            lambda conn: _add_column_if_missing(
                conn,
                "engineering_experiences",
                "hindsight_sync_error",
                "TEXT",
            ),
        ),
        (
            "0007_ensure_experience_sync_status_index",
            lambda conn: conn.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS "
                    "ix_engineering_experiences_hindsight_sync_status "
                    "ON engineering_experiences (hindsight_sync_status)"
                )
            ),
        ),
        (
            "0008_ensure_agent_runs_indexes",
            lambda conn: (
                _create_index_if_table_exists(
                    conn, "agent_runs", "ix_agent_runs_owner_id", "owner_id"
                ),
                _create_index_if_table_exists(
                    conn, "agent_runs", "ix_agent_runs_outcome_status", "outcome_status"
                ),
            ),
        ),
        (
            "0009_ensure_github_indexes",
            lambda conn: (
                _create_index_if_table_exists(
                    conn, "github_oauth_states", "ix_github_oauth_states_user_id", "user_id"
                ),
                _create_index_if_table_exists(
                    conn, "github_connections", "ix_github_connections_user_id", "user_id"
                ),
                _create_index_if_table_exists(
                    conn, "github_installations", "ix_github_installations_owner_id", "owner_id"
                ),
                _create_index_if_table_exists(
                    conn,
                    "github_repository_links",
                    "ix_github_repository_links_owner_id",
                    "owner_id",
                ),
                _create_index_if_table_exists(
                    conn,
                    "github_repository_links",
                    "ix_github_repository_links_project_id",
                    "project_id",
                ),
            ),
        ),
        (
            "0010_unique_github_repo_per_owner",
            lambda conn: _create_index_if_table_exists(
                conn,
                "github_repository_links",
                "uq_github_repo_links_owner_repo",
                "owner_id, github_repo_id",
                unique=True,
            ),
        ),
        (
            "0011_add_github_oauth_state_return_url",
            lambda conn: (
                _add_column_if_missing(
                    conn, "github_oauth_states", "return_url", "VARCHAR(500)"
                )
                if inspect(conn).has_table("github_oauth_states")
                else None
            ),
        ),
        (
            "0012_add_github_repo_link_index_counts",
            lambda conn: (
                (
                    _add_column_if_missing(
                        conn, "github_repository_links", "indexed_branch", "VARCHAR(120)"
                    ),
                    _add_column_if_missing(
                        conn,
                        "github_repository_links",
                        "indexed_files_count",
                        "INTEGER NOT NULL DEFAULT 0",
                    ),
                    _add_column_if_missing(
                        conn,
                        "github_repository_links",
                        "indexed_chunks_count",
                        "INTEGER NOT NULL DEFAULT 0",
                    ),
                    _add_column_if_missing(
                        conn,
                        "github_repository_links",
                        "skipped_files_count",
                        "INTEGER NOT NULL DEFAULT 0",
                    ),
                )
                if inspect(conn).has_table("github_repository_links")
                else None
            ),
        ),
        (
            "0013_ensure_code_index_indexes",
            lambda conn: (
                _create_index_if_table_exists(
                    conn,
                    "indexed_repository_files",
                    "ix_indexed_repo_files_link_id",
                    "repository_link_id",
                ),
                _create_index_if_table_exists(
                    conn,
                    "indexed_repository_files",
                    "ix_indexed_repo_files_owner_project",
                    "owner_id, project_id",
                ),
                _create_index_if_table_exists(
                    conn,
                    "indexed_code_chunks",
                    "ix_indexed_code_chunks_owner_project",
                    "owner_id, project_id",
                ),
                _create_index_if_table_exists(
                    conn,
                    "indexed_code_chunks",
                    "ix_indexed_code_chunks_language",
                    "language",
                ),
            ),
        ),
        (
            "0014_create_code_chunks_fts_table",
            lambda conn: conn.execute(
                text(
                    """
                    CREATE VIRTUAL TABLE IF NOT EXISTS code_chunks_fts USING fts5(
                        chunk_id UNINDEXED,
                        owner_id UNINDEXED,
                        project_id UNINDEXED,
                        file_path,
                        symbol_name,
                        language,
                        content,
                        tokenize='porter unicode61'
                    )
                    """
                )
            ),
        ),
        (
            "0015_add_agent_run_dual_retrieval_columns",
            lambda conn: (
                (
                    _add_column_if_missing(
                        conn,
                        "agent_runs",
                        "retrieved_code_chunks_json",
                        "JSON NOT NULL DEFAULT '[]'",
                    ),
                    _add_column_if_missing(
                        conn,
                        "agent_runs",
                        "code_evidence_json",
                        "JSON NOT NULL DEFAULT '[]'",
                    ),
                    _add_column_if_missing(
                        conn,
                        "agent_runs",
                        "code_retrieval_status",
                        "VARCHAR(32) NOT NULL DEFAULT 'disabled'",
                    ),
                    _add_column_if_missing(
                        conn, "agent_runs", "code_retrieval_notice", "TEXT"
                    ),
                    _add_column_if_missing(
                        conn,
                        "agent_runs",
                        "private_code_consented",
                        "BOOLEAN NOT NULL DEFAULT 0",
                    ),
                )
                if inspect(conn).has_table("agent_runs")
                else None
            ),
        ),
        (
            "0016_add_password_reset_tables",
            lambda conn: (
                conn.execute(
                    text(
                        """
                        CREATE TABLE IF NOT EXISTS password_reset_tokens (
                            id VARCHAR(36) PRIMARY KEY,
                            user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                            token_hash VARCHAR(64) NOT NULL UNIQUE,
                            expires_at DATETIME NOT NULL,
                            used_at DATETIME,
                            invalidated_at DATETIME,
                            requested_ip VARCHAR(64),
                            created_at DATETIME NOT NULL,
                            updated_at DATETIME NOT NULL
                        )
                        """
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_password_reset_tokens_user_id "
                        "ON password_reset_tokens (user_id)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_password_reset_tokens_token_hash "
                        "ON password_reset_tokens (token_hash)"
                    )
                ),
                conn.execute(
                    text(
                        """
                        CREATE TABLE IF NOT EXISTS password_reset_attempts (
                            id VARCHAR(36) PRIMARY KEY,
                            lookup_key VARCHAR(128) NOT NULL,
                            created_at DATETIME NOT NULL,
                            updated_at DATETIME NOT NULL
                        )
                        """
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_password_reset_attempts_lookup_key "
                        "ON password_reset_attempts (lookup_key)"
                    )
                ),
            ),
        ),
        (
            "0017_add_sync_reliability_and_outbox",
            lambda conn: (
                (
                    _add_column_if_missing(
                        conn,
                        "engineering_experiences",
                        "sync_revision",
                        "INTEGER NOT NULL DEFAULT 1",
                    )
                    if inspect(conn).has_table("engineering_experiences")
                    else None
                ),
                conn.execute(
                    text(
                        """
                        CREATE TABLE IF NOT EXISTS hindsight_sync_jobs (
                            id VARCHAR(36) PRIMARY KEY,
                            owner_id VARCHAR(36) NOT NULL,
                            operation_type VARCHAR(32) NOT NULL,
                            experience_id VARCHAR(36),
                            project_id VARCHAR(36),
                            bank_id VARCHAR(255) NOT NULL,
                            document_id VARCHAR(255),
                            target_revision INTEGER,
                            dedupe_key VARCHAR(255) NOT NULL UNIQUE,
                            status VARCHAR(24) NOT NULL DEFAULT 'pending',
                            attempt_count INTEGER NOT NULL DEFAULT 0,
                            max_attempts INTEGER NOT NULL DEFAULT 6,
                            next_retry_at DATETIME NOT NULL,
                            locked_by VARCHAR(64),
                            locked_until DATETIME,
                            error_category VARCHAR(32),
                            last_error TEXT,
                            completed_at DATETIME,
                            created_at DATETIME NOT NULL,
                            updated_at DATETIME NOT NULL
                        )
                        """
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_owner_id "
                        "ON hindsight_sync_jobs (owner_id)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_operation_type "
                        "ON hindsight_sync_jobs (operation_type)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_experience_id "
                        "ON hindsight_sync_jobs (experience_id)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_project_id "
                        "ON hindsight_sync_jobs (project_id)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_bank_id "
                        "ON hindsight_sync_jobs (bank_id)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_status "
                        "ON hindsight_sync_jobs (status)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_next_retry_at "
                        "ON hindsight_sync_jobs (next_retry_at)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_locked_until "
                        "ON hindsight_sync_jobs (locked_until)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_status_retry "
                        "ON hindsight_sync_jobs (status, next_retry_at)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_hindsight_sync_jobs_owner_op_status "
                        "ON hindsight_sync_jobs (owner_id, operation_type, status)"
                    )
                ),
            ),
        ),
        (
            "0018_add_ingestion_candidates",
            lambda conn: (
                (
                    (
                        _add_column_if_missing(
                            conn,
                            "engineering_experiences",
                            "source_url",
                            "VARCHAR(500)",
                        ),
                        _add_column_if_missing(
                            conn,
                            "engineering_experiences",
                            "external_id",
                            "VARCHAR(255)",
                        ),
                        _add_column_if_missing(
                            conn,
                            "engineering_experiences",
                            "content_hash",
                            "VARCHAR(64)",
                        ),
                        conn.execute(
                            text(
                                "CREATE INDEX IF NOT EXISTS ix_engineering_experiences_external_id "
                                "ON engineering_experiences (external_id)"
                            )
                        ),
                        conn.execute(
                            text(
                                "CREATE INDEX IF NOT EXISTS ix_engineering_experiences_content_hash "
                                "ON engineering_experiences (content_hash)"
                            )
                        ),
                    )
                    if inspect(conn).has_table("engineering_experiences")
                    else None
                ),
                conn.execute(
                    text(
                        """
                        CREATE TABLE IF NOT EXISTS ingestion_candidates (
                            id VARCHAR(36) PRIMARY KEY,
                            project_id VARCHAR(36) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                            author_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                            source_type VARCHAR(32) NOT NULL,
                            source_ref VARCHAR(255),
                            source_url VARCHAR(500),
                            external_id VARCHAR(255),
                            title VARCHAR(255),
                            raw_content TEXT NOT NULL,
                            normalized_payload_json JSON,
                            content_hash VARCHAR(64) NOT NULL,
                            status VARCHAR(32) NOT NULL DEFAULT 'pending_review',
                            confidence VARCHAR(32),
                            normalization_error TEXT,
                            review_notes TEXT,
                            approved_experience_id VARCHAR(36) REFERENCES engineering_experiences(id) ON DELETE SET NULL,
                            reviewed_at DATETIME,
                            created_at DATETIME NOT NULL,
                            updated_at DATETIME NOT NULL
                        )
                        """
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_ingestion_candidates_project_id "
                        "ON ingestion_candidates (project_id)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_ingestion_candidates_author_id "
                        "ON ingestion_candidates (author_id)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_ingestion_candidates_source_type "
                        "ON ingestion_candidates (source_type)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_ingestion_candidates_external_id "
                        "ON ingestion_candidates (external_id)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_ingestion_candidates_content_hash "
                        "ON ingestion_candidates (content_hash)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_ingestion_candidates_status "
                        "ON ingestion_candidates (status)"
                    )
                ),
                conn.execute(
                    text(
                        "CREATE INDEX IF NOT EXISTS ix_ingestion_candidates_approved_experience_id "
                        "ON ingestion_candidates (approved_experience_id)"
                    )
                ),
            ),
        ),
        (
            "0019_add_candidate_metadata_json",
            lambda conn: (
                _add_column_if_missing(
                    conn,
                    "ingestion_candidates",
                    "metadata_json",
                    "JSON",
                )
                if inspect(conn).has_table("ingestion_candidates")
                else None
            ),
        ),
    ]

    with engine.begin() as conn:
        conn.execute(
            text(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    id VARCHAR(100) PRIMARY KEY,
                    applied_at DATETIME NOT NULL
                )
                """
            )
        )
        applied_ids = {
            row[0]
            for row in conn.execute(text("SELECT id FROM schema_migrations")).fetchall()
        }

        for migration_id, operation in migrations:
            # Always verify/apply column or index presence cleanly even if partially applied,
            # then record the migration ID if not yet recorded.
            operation(conn)
            if migration_id not in applied_ids:
                conn.execute(
                    text(
                        "INSERT INTO schema_migrations (id, applied_at) "
                        "VALUES (:id, :applied_at)"
                    ),
                    {
                        "id": migration_id,
                        "applied_at": datetime.now(timezone.utc).isoformat(),
                    },
                )
