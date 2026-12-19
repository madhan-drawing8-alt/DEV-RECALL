"""Comprehensive tests for Step 2G password recovery, change password, rate limiting, and session revocation."""

from datetime import datetime, timedelta, timezone
import logging
from pathlib import Path

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event, inspect, select
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_email_service
from app.core.config import Settings, get_settings
from app.db.base import Base
from app.db.migrations import run_migrations
from app.db.session import get_db
from app.main import create_app
from app.models.auth_session import AuthSession
from app.models.password_reset import PasswordResetToken
from app.models.user import User
from app.services.email import EmailDeliveryResult, EmailDeliveryService
from app.services.password_recovery import hash_reset_token


class CapturingEmailService(EmailDeliveryService):
    """Test double that simulates configured SMTP delivery without network I/O."""

    def __init__(self, settings: Settings) -> None:
        super().__init__(settings)
        self.sent_messages: list[dict[str, str]] = []

    @property
    def is_configured(self) -> bool:
        return True

    def send_password_reset_email(
        self,
        *,
        recipient_email: str,
        recipient_name: str | None,
        raw_token: str,
        expire_minutes: int,
    ) -> EmailDeliveryResult:
        self.sent_messages.append(
            {
                "recipient_email": recipient_email,
                "recipient_name": recipient_name or "",
                "raw_token": raw_token,
                "reset_link": self.build_reset_link(raw_token),
                "expire_minutes": str(expire_minutes),
            }
        )
        return EmailDeliveryResult(configured=True, sent=True)


def _make_client(
    tmp_path: Path,
    *,
    rate_limit_max: int = 5,
    capture_email: bool = False,
) -> tuple[TestClient, sessionmaker, CapturingEmailService | None]:
    db_file = tmp_path / "test_recovery.db"
    test_engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(test_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _):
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

    test_settings = Settings(
        email_enabled=capture_email,
        smtp_host="smtp.example.local" if capture_email else None,
        email_from="noreply@devrecall.local" if capture_email else None,
        password_reset_rate_limit_max_attempts=rate_limit_max,
        password_reset_rate_limit_window_seconds=900,
        password_reset_token_expire_minutes=30,
    )

    app = create_app()

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    email_spy: CapturingEmailService | None = None
    if capture_email:
        email_spy = CapturingEmailService(test_settings)
        app.dependency_overrides[get_email_service] = lambda: email_spy
    else:
        app.dependency_overrides[get_email_service] = (
            lambda: EmailDeliveryService(test_settings)
        )

    client = TestClient(app)
    client._test_engine = test_engine  # type: ignore[attr-defined]
    return client, TestingSessionLocal, email_spy


def _register(
    client: TestClient,
    *,
    email: str = "alice@devrecall.local",
    username: str = "alice_dev",
    password: str = "InitialPass123!",
) -> dict:
    resp = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "username": username,
            "full_name": "Alice Dev",
            "password": password,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_migration_0016_creates_password_reset_tables(tmp_path: Path) -> None:
    client, _, _ = _make_client(tmp_path)
    with client:
        inspector = inspect(client._test_engine)  # type: ignore[attr-defined]
        tables = set(inspector.get_table_names())
        assert "password_reset_tokens" in tables
        assert "password_reset_attempts" in tables
    client._test_engine.dispose()  # type: ignore[attr-defined]


def test_forgot_password_generic_response_when_email_unconfigured_and_unknown_email(
    tmp_path: Path,
) -> None:
    client, SessionLocal, _ = _make_client(tmp_path, capture_email=False)
    with client:
        _register(client, email="alice@devrecall.local", username="alice_dev")

        known_resp = client.post(
            "/api/auth/forgot-password",
            json={"email": "alice@devrecall.local"},
        )
        unknown_resp = client.post(
            "/api/auth/forgot-password",
            json={"email": "nobody@devrecall.local"},
        )

        assert known_resp.status_code == 200
        assert unknown_resp.status_code == 200
        known_body = known_resp.json()
        unknown_body = unknown_resp.json()

        # Identical generic message/notice prevents user-existence enumeration.
        assert known_body == unknown_body
        assert known_body["email_delivery_configured"] is False
        assert "not configured" in known_body["delivery_notice"].lower()
        assert "token" not in str(known_body).lower() or "reset" in known_body["message"]

        with SessionLocal() as db:
            tokens = db.scalars(select(PasswordResetToken)).all()
            assert len(tokens) == 1
            assert len(tokens[0].token_hash) == 64
    client._test_engine.dispose()  # type: ignore[attr-defined]


def test_reset_token_lifecycle_single_use_expiry_and_session_revocation(
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO)
    client, SessionLocal, email_spy = _make_client(tmp_path, capture_email=True)
    with client:
        reg = _register(
            client,
            email="alice@devrecall.local",
            username="alice_dev",
            password="OldPassword123!",
        )
        session1_token = reg["access_token"]

        login2 = client.post(
            "/api/auth/login",
            json={"identifier": "alice_dev", "password": "OldPassword123!"},
        )
        assert login2.status_code == 200
        session2_token = login2.json()["access_token"]

        forgot = client.post(
            "/api/auth/forgot-password",
            json={"email": "ALICE@DEVRECALL.LOCAL"},
        )
        assert forgot.status_code == 200
        assert forgot.json()["email_delivery_configured"] is True

        assert email_spy is not None and len(email_spy.sent_messages) == 1
        raw_token = email_spy.sent_messages[0]["raw_token"]
        assert raw_token not in forgot.text
        assert raw_token not in caplog.text

        # Only SHA-256 hash stored in SQLite, never raw token.
        with SessionLocal() as db:
            stored = db.scalar(select(PasswordResetToken))
            assert stored is not None
            assert stored.token_hash == hash_reset_token(raw_token)
            assert stored.token_hash != raw_token

        # Token validates cleanly.
        validate_resp = client.post(
            "/api/auth/reset-password/validate",
            json={"token": raw_token},
        )
        assert validate_resp.status_code == 200
        assert validate_resp.json()["valid"] is True

        # Reset password with new strong password.
        reset_resp = client.post(
            "/api/auth/reset-password",
            json={"token": raw_token, "new_password": "NewPassword456!"},
        )
        assert reset_resp.status_code == 200
        assert reset_resp.json()["sessions_revoked"] == 2
        assert "password_hash" not in reset_resp.text

        # Both old JWT sessions must now be rejected.
        for old_token in (session1_token, session2_token):
            me_resp = client.get(
                "/api/auth/me",
                headers={"Authorization": f"Bearer {old_token}"},
            )
            assert me_resp.status_code == 401
            assert me_resp.json()["error"]["code"] == "session_revoked"

        # Replaying the consumed reset token must fail.
        replay_validate = client.post(
            "/api/auth/reset-password/validate",
            json={"token": raw_token},
        )
        assert replay_validate.status_code == 400
        replay_reset = client.post(
            "/api/auth/reset-password",
            json={"token": raw_token, "new_password": "AnotherPassword789!"},
        )
        assert replay_reset.status_code == 400

        # Old password rejected, new password accepted.
        bad_login = client.post(
            "/api/auth/login",
            json={"identifier": "alice@devrecall.local", "password": "OldPassword123!"},
        )
        assert bad_login.status_code == 401

        good_login = client.post(
            "/api/auth/login",
            json={"identifier": "alice@devrecall.local", "password": "NewPassword456!"},
        )
        assert good_login.status_code == 200
        with SessionLocal() as db:
            user = db.scalar(select(User).where(User.username == "alice_dev"))
            assert user is not None and user.password_hash is not None
            assert user.password_hash.startswith("pbkdf2_sha256$")
    client._test_engine.dispose()  # type: ignore[attr-defined]


def test_expired_and_invalid_reset_tokens_are_rejected(tmp_path: Path) -> None:
    client, SessionLocal, email_spy = _make_client(tmp_path, capture_email=True)
    with client:
        _register(client)
        client.post(
            "/api/auth/forgot-password",
            json={"email": "alice@devrecall.local"},
        )
        assert email_spy is not None
        raw_token = email_spy.sent_messages[0]["raw_token"]

        with SessionLocal() as db:
            record = db.scalar(select(PasswordResetToken))
            assert record is not None
            record.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            db.add(record)
            db.commit()

        expired_validate = client.post(
            "/api/auth/reset-password/validate",
            json={"token": raw_token},
        )
        assert expired_validate.status_code == 400
        assert expired_validate.json()["error"]["code"] == "invalid_or_expired_reset_token"

        expired_reset = client.post(
            "/api/auth/reset-password",
            json={"token": raw_token, "new_password": "UpdatedPass999!"},
        )
        assert expired_reset.status_code == 400

        bogus_reset = client.post(
            "/api/auth/reset-password",
            json={"token": "completely-invalid-reset-token-value", "new_password": "UpdatedPass999!"},
        )
        assert bogus_reset.status_code == 400
    client._test_engine.dispose()  # type: ignore[attr-defined]


def test_authenticated_change_password_verifies_current_and_revokes_other_sessions(
    tmp_path: Path,
) -> None:
    client, SessionLocal, _ = _make_client(tmp_path, capture_email=False)
    with client:
        reg = _register(client, password="FirstPassword123!")
        primary_token = reg["access_token"]

        other_login = client.post(
            "/api/auth/login",
            json={"identifier": "alice_dev", "password": "FirstPassword123!"},
        )
        assert other_login.status_code == 200
        other_token = other_login.json()["access_token"]

        # Incorrect current password returns 400 (does NOT break current session).
        wrong_resp = client.post(
            "/api/auth/change-password",
            headers={"Authorization": f"Bearer {primary_token}"},
            json={
                "current_password": "WrongPassword999!",
                "new_password": "SecondPassword456!",
            },
        )
        assert wrong_resp.status_code == 400
        assert wrong_resp.json()["error"]["code"] == "incorrect_current_password"

        # Same password rejected cleanly.
        same_resp = client.post(
            "/api/auth/change-password",
            headers={"Authorization": f"Bearer {primary_token}"},
            json={
                "current_password": "FirstPassword123!",
                "new_password": "FirstPassword123!",
            },
        )
        assert same_resp.status_code == 400

        # Valid change password updates hash, revokes other session, keeps primary active.
        ok_resp = client.post(
            "/api/auth/change-password",
            headers={"Authorization": f"Bearer {primary_token}"},
            json={
                "current_password": "FirstPassword123!",
                "new_password": "SecondPassword456!",
            },
        )
        assert ok_resp.status_code == 200
        assert ok_resp.json()["sessions_revoked"] == 1

        # Current session still valid.
        me_primary = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {primary_token}"},
        )
        assert me_primary.status_code == 200

        # Other session must be revoked.
        me_other = client.get(
            "/api/auth/me",
            headers={"Authorization": f"Bearer {other_token}"},
        )
        assert me_other.status_code == 401
        assert me_other.json()["error"]["code"] == "session_revoked"

        # Verify login with new password succeeds while old fails.
        assert (
            client.post(
                "/api/auth/login",
                json={"identifier": "alice_dev", "password": "FirstPassword123!"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/auth/login",
                json={"identifier": "alice_dev", "password": "SecondPassword456!"},
            ).status_code
            == 200
        )

        with SessionLocal() as db:
            sessions = db.scalars(select(AuthSession)).all()
            assert len(sessions) == 3
    client._test_engine.dispose()  # type: ignore[attr-defined]


def test_forgot_password_rate_limiting(tmp_path: Path) -> None:
    client, _, _ = _make_client(tmp_path, rate_limit_max=3)
    with client:
        _register(client, email="rate@devrecall.local", username="rate_dev")

        for _ in range(3):
            ok = client.post(
                "/api/auth/forgot-password",
                json={"email": "rate@devrecall.local"},
            )
            assert ok.status_code == 200

        blocked = client.post(
            "/api/auth/forgot-password",
            json={"email": "rate@devrecall.local"},
        )
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "rate_limit_exceeded"
    client._test_engine.dispose()  # type: ignore[attr-defined]
