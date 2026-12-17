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
