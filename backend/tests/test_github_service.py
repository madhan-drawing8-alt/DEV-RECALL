"""Unit tests for Phase 5 Milestone 1 GitHubService crypto, JWT, OAuth state & isolation."""

import asyncio
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import jwt
import pytest
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from pydantic import ValidationError
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.core.exceptions import AppError
from app.core.security import hash_password
from app.db.base import Base
from app.db.migrations import run_migrations
from app.models.github import GitHubConnection, GitHubInstallation, GitHubOAuthState
from app.models.user import User
from app.services.github import GitHubService


def _generate_rsa_keypair_pem() -> tuple[str, str]:
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    priv_pem = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("ascii")
    pub_pem = (
        private_key.public_key()
        .public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        .decode("ascii")
    )
    return priv_pem, pub_pem


def _make_github_settings(
    priv_pem: str | None = None,
    fernet_key: str | None = None,
    **overrides: object,
) -> Settings:
    defaults: dict[str, object] = {
        "_env_file": None,
        "jwt_secret_key": "test-devrecall-phase5-jwt-secret-key-32-chars",
        "github_enabled": True,
        "github_app_id": "123456",
        "github_app_slug": "devrecall-test-app",
        "github_client_id": "Iv1.testclientid",
        "github_client_secret": "test-github-client-secret-value",
        "github_app_private_key": priv_pem,
        "github_token_encryption_key": fernet_key or Fernet.generate_key().decode("ascii"),
        "github_oauth_redirect_uri": "http://127.0.0.1:8000/api/github/callback",
        "github_state_ttl_seconds": 300,
    }
    defaults.update(overrides)
    return Settings(**defaults)  # type: ignore[arg-type]


def _make_db_session(tmp_path: Path) -> Session:
    db_file = tmp_path / "github_service_unit.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _set_pragma(conn, _) -> None:
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(bind=engine)
    run_migrations(engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    return SessionLocal()


def test_github_settings_validation_and_secret_masking() -> None:
    priv_pem, _ = _generate_rsa_keypair_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    cfg = _make_github_settings(priv_pem=priv_pem, fernet_key=fernet_key)
    rep = repr(cfg)
    assert "test-github-client-secret-value" not in rep
    assert fernet_key not in rep
    assert "PRIVATE KEY" not in rep

    with pytest.raises(ValidationError):
        _make_github_settings(github_oauth_redirect_uri="ftp://bad.example.com")

    with pytest.raises(ValidationError):
        _make_github_settings(github_state_ttl_seconds=10)


def test_disabled_or_unconfigured_github_fails_safely() -> None:
    disabled_svc = GitHubService(
        settings=_make_github_settings(
            github_enabled=False, github_client_secret=None
        )
    )
    st = disabled_svc.get_config_status()
    assert st.status == "disabled"
    assert not st.configured
    assert "GITHUB_ENABLED=true" in st.missing_config

    with pytest.raises(AppError) as exc_info:
        disabled_svc.generate_app_jwt()
    assert exc_info.value.code == "github_not_configured"
    assert exc_info.value.status_code == 503

    bad_fernet_svc = GitHubService(
        settings=_make_github_settings(
            priv_pem="unused",
            github_token_encryption_key="not-a-valid-fernet-key",
        )
    )
    assert bad_fernet_svc.get_config_status().status == "unconfigured"


def test_rs256_app_jwt_generation_claims_and_key_path_loading(tmp_path: Path) -> None:
    priv_pem, pub_pem = _generate_rsa_keypair_pem()
    key_file = tmp_path / "github-app.pem"
    key_file.write_text(priv_pem, encoding="utf-8")

    svc = GitHubService(
        settings=_make_github_settings(
            priv_pem=None,
            github_app_private_key_path=str(key_file),
        )
    )
    assert svc.get_config_status().status == "ready"

    token = svc.generate_app_jwt(ttl_seconds=900)  # Clamped to GitHub max 600s.
    decoded = jwt.decode(
        token,
        pub_pem,
        algorithms=["RS256"],
        options={"verify_aud": False},
    )
    assert decoded["iss"] == "123456"
    assert 500 <= (decoded["exp"] - decoded["iat"]) <= 660


def test_fernet_token_encryption_decryption_and_rotation_failure() -> None:
    priv_pem, _ = _generate_rsa_keypair_pem()
    key1 = Fernet.generate_key().decode("ascii")
    key2 = Fernet.generate_key().decode("ascii")

    svc1 = GitHubService(settings=_make_github_settings(priv_pem=priv_pem, fernet_key=key1))
    svc2 = GitHubService(settings=_make_github_settings(priv_pem=priv_pem, fernet_key=key2))

    raw_token = "ghu_example_secret_user_oauth_token_12345"
    ciphertext = svc1.encrypt_token(raw_token)
    assert ciphertext != raw_token
    assert raw_token not in ciphertext
    assert svc1.decrypt_token(ciphertext) == raw_token

    with pytest.raises(AppError) as exc_info:
        svc2.decrypt_token(ciphertext)
    assert exc_info.value.code == "github_token_corrupted"
    assert exc_info.value.status_code == 401


def test_oauth_state_expiry_user_binding_and_replay_protection(tmp_path: Path) -> None:
    priv_pem, _ = _generate_rsa_keypair_pem()
    svc = GitHubService(settings=_make_github_settings(priv_pem=priv_pem))
    db = _make_db_session(tmp_path)

    try:
        alice = User(
            email="alice@devrecall.local",
            username="alice_state",
            password_hash=hash_password("StrongPassword123!"),
        )
        bob = User(
            email="bob@devrecall.local",
            username="bob_state",
            password_hash=hash_password("StrongPassword123!"),
        )
        db.add_all([alice, bob])
        db.commit()
        db.refresh(alice)
        db.refresh(bob)

        state_token, _ = svc.create_oauth_state(db, alice.id)

        # Tampered state must fail.
        with pytest.raises(AppError) as tamper_exc:
            svc.consume_oauth_state(db, f"{state_token}tampered")
        assert tamper_exc.value.code == "invalid_oauth_state"

        # Different user binding must fail with 403 without consuming Alice's nonce.
        with pytest.raises(AppError) as mismatch_exc:
            svc.consume_oauth_state(db, state_token, expected_user_id=bob.id)
        assert mismatch_exc.value.code == "oauth_state_user_mismatch"
        assert mismatch_exc.value.status_code == 403

        # Valid consumption succeeds once and binds to Alice.
        resolved = svc.consume_oauth_state(db, state_token, expected_user_id=alice.id)
        assert resolved.id == alice.id

        # Second attempt (replay) must fail immediately.
        with pytest.raises(AppError) as replay_exc:
            svc.consume_oauth_state(db, state_token, expected_user_id=alice.id)
        assert replay_exc.value.code == "oauth_state_replayed"

        # Expired state in SQLite must fail even if signature was forced past check.
        state_exp, _ = svc.create_oauth_state(db, alice.id)
        nonce = jwt.decode(
            state_exp,
            "test-devrecall-phase5-jwt-secret-key-32-chars",
            algorithms=["HS256"],
        )["jti"]
        row = db.get(GitHubOAuthState, nonce)
        assert row is not None
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=30)
        db.add(row)
        db.commit()
        with pytest.raises(AppError) as exp_exc:
            svc.consume_oauth_state(db, state_exp)
        assert exp_exc.value.code == "oauth_state_expired"
    finally:
        engine = db.get_bind()
        db.close()
        engine.dispose()  # type: ignore[union-attr]


def test_ephemeral_installation_token_read_only_scope_and_redaction(tmp_path: Path) -> None:
    priv_pem, _ = _generate_rsa_keypair_pem()
    db = _make_db_session(tmp_path)
    captured_requests: list[tuple[str, dict | None]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = (
            json.loads(request.content.decode("utf-8"))
            if request.content
            else None
        )
        captured_requests.append((str(request.url), body))
        if request.url.path == "/user/installations":
            return httpx.Response(
                200,
                json={
                    "installations": [
                        {
                            "id": 9001,
                            "account": {"login": "acme-org", "type": "Organization"},
                            "repository_selection": "selected",
                            "permissions": {"contents": "read", "metadata": "read"},
                        }
                    ]
                },
            )
        if request.url.path == "/app/installations/9001/access_tokens":
            return httpx.Response(
                201,
                json={
                    "token": "ghs_ephemeral_read_only_token_xyz",
                    "expires_at": "2030-01-01T00:00:00Z",
                },
            )
        return httpx.Response(404, json={"message": "Not found"})

    svc = GitHubService(
        settings=_make_github_settings(priv_pem=priv_pem),
        http_client_factory=lambda _: httpx.AsyncClient(
            transport=httpx.MockTransport(handler)
        ),
    )

    try:
        alice = User(
            email="alice_inst@devrecall.local",
            username="alice_inst",
            password_hash=hash_password("StrongPassword123!"),
        )
        bob = User(
            email="bob_inst@devrecall.local",
            username="bob_inst",
            password_hash=hash_password("StrongPassword123!"),
        )
        db.add_all([alice, bob])
        db.commit()
        db.refresh(alice)
        db.refresh(bob)

        conn = GitHubConnection(
            user_id=alice.id,
            github_user_id="42",
            github_login="alice-gh",
            encrypted_access_token=svc.encrypt_token("ghu_alice_oauth_secret"),
        )
        db.add(conn)
        db.commit()
        db.refresh(conn)

        inst = GitHubInstallation(
            connection_id=conn.id,
            owner_id=alice.id,
            installation_id=9001,
            account_login="acme-org",
            account_type="Organization",
            repository_selection="selected",
            permissions_json={"contents": "read", "metadata": "read"},
        )
        db.add(inst)
        db.commit()

        async def run() -> None:
            token, expires_at = await svc.create_ephemeral_installation_token(
                db, alice, 9001
            )
            assert token == "ghs_ephemeral_read_only_token_xyz"
            assert expires_at is not None

            # Bob cannot mint installation token for Alice's installation.
            with pytest.raises(AppError) as cross_exc:
                await svc.create_ephemeral_installation_token(db, bob, 9001)
            assert cross_exc.value.status_code in {400, 404}

            await svc.aclose()

        asyncio.run(run())

        mint_call = [c for c in captured_requests if "/access_tokens" in c[0]]
        assert len(mint_call) == 1
        assert mint_call[0][1] == {"permissions": {"contents": "read", "metadata": "read"}}

        # Secret redaction strips credentials cleanly.
        sanitized = svc._sanitize_error(
            "Error with Bearer ghu_alice_oauth_secret and test-github-client-secret-value",
            "ghu_alice_oauth_secret",
        )
        assert "ghu_alice_oauth_secret" not in sanitized
        assert "test-github-client-secret-value" not in sanitized
        assert "[REDACTED]" in sanitized
    finally:
        engine = db.get_bind()
        db.close()
        engine.dispose()  # type: ignore[union-attr]
