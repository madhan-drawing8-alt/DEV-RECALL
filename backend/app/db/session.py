"""SQLite engine, session factory, and database health helpers."""

from collections.abc import Generator
import os
from typing import Any

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings, validate_runtime_database_settings
from app.db.base import Base


def _build_engine(database_url: str) -> Engine:
    """Create a configured SQLAlchemy engine for SQLite or compatible URLs."""
    connect_args: dict[str, Any] = {}
    if database_url.startswith("sqlite"):
        connect_args["check_same_thread"] = False

    db_engine = create_engine(
        database_url,
        connect_args=connect_args,
        future=True,
    )

    if database_url.startswith("sqlite"):

        @event.listens_for(db_engine, "connect")
        def _set_sqlite_pragma(dbapi_connection: Any, _: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return db_engine


settings = get_settings()
if "PYTEST_CURRENT_TEST" not in os.environ:
    validate_runtime_database_settings(settings)
engine = _build_engine(settings.database_url)
SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
)


def init_db() -> None:
    """Import ORM models, create missing tables, and run safe migrations."""
    import app.models  # noqa: F401
    from app.db.migrations import run_migrations

    Base.metadata.create_all(bind=engine)
    run_migrations(engine)


def get_db() -> Generator[Session, None, None]:
    """Yield a database session per request and ensure cleanup."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def check_db_connection(db: Session) -> bool:
    """Verify database connectivity by executing a lightweight query."""
    db.execute(text("SELECT 1"))
    return True
