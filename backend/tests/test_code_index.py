"""Tests for Milestone 4 SQLite FTS5 code indexing, exclusions, chunking, and search."""

import base64
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from cryptography.fernet import Fernet
from sqlalchemy import text

from app.services.code_index import chunk_source_file, is_excluded_index_path
from tests.test_github_routes import (
    FakeGitHubTransport,
    _build_client,
    _generate_priv_pem,
    _headers,
    _register,
)


def _b64(content: str) -> str:
    return base64.b64encode(content.encode("utf-8")).decode("ascii")


class FakeIndexGitHubTransport(FakeGitHubTransport):
    """Extends mock GitHub transport with commit head, recursive git tree, and git blobs."""

    def __init__(self) -> None:
        super().__init__()
        self.head_sha = "commit_sha_1111111"
        self.tree_entries: list[dict[str, Any]] = [
            {"path": "src/payments.py", "type": "blob", "sha": "blob_py_1", "size": 240},
            {"path": "frontend/AuthButton.tsx", "type": "blob", "sha": "blob_ts_1", "size": 190},
            {"path": "README.md", "type": "blob", "sha": "blob_md_1", "size": 110},
            # Must be excluded:
            {"path": ".env", "type": "blob", "sha": "blob_env", "size": 45},
            {"path": ".env.local", "type": "blob", "sha": "blob_env_local", "size": 45},
            {"path": "config/service-account.json", "type": "blob", "sha": "blob_cred", "size": 90},
            {"path": "node_modules/pkg/index.js", "type": "blob", "sha": "blob_nm", "size": 100},
            {"path": "package-lock.json", "type": "blob", "sha": "blob_lock", "size": 500},
            {"path": "assets/logo.png", "type": "blob", "sha": "blob_png", "size": 400},
            {"path": "dist/bundle.min.js", "type": "blob", "sha": "blob_min", "size": 400},
        ]
        self.blobs_by_sha: dict[str, str] = {
            "blob_py_1": (
                "import httpx\n\n"
                "def retry_payment_charge(invoice_id: str) -> bool:\n"
                "    \"\"\"Idempotent retry handler for payment webhook failures.\"\"\"\n"
                "    return invoice_id.startswith('inv_')\n\n"
                "class WebhookVerifier:\n"
                "    def verify_signature(self, payload: bytes) -> bool:\n"
                "        return len(payload) > 0\n"
            ),
            "blob_ts_1": (
                "import React from 'react';\n\n"
                "export function AuthConnectButton({ onClick }: { onClick: () => void }) {\n"
                "  return <button onClick={onClick}>Connect GitHub</button>;\n"
                "}\n"
            ),
            "blob_md_1": (
                "# Payment Architecture\n\n"
                "Uses exponential backoff for payment webhook delivery.\n\n"
                "## Rate Limit Handling\n\n"
                "Respects Retry-After headers cleanly.\n"
            ),
            "blob_env": "SECRET_KEY=must_never_be_indexed\n",
        }
        self.fetched_blob_shas: list[str] = []
        self.fail_blobs_rate_limit = False

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path

        if path == "/repos/alice-octocat/payment-service/commits/main":
            return httpx.Response(200, json={"sha": self.head_sha})

        if path.startswith("/repos/alice-octocat/payment-service/git/trees/"):
            return httpx.Response(
                200,
                json={"sha": self.head_sha, "truncated": False, "tree": self.tree_entries},
            )

        if path.startswith("/repos/alice-octocat/payment-service/git/blobs/"):
            if self.fail_blobs_rate_limit:
                return httpx.Response(
                    429,
                    headers={"X-RateLimit-Remaining": "0"},
                    json={"message": "API rate limit exceeded"},
                )
            sha = path.rsplit("/", 1)[-1]
            self.fetched_blob_shas.append(sha)
            content = self.blobs_by_sha.get(sha)
            if content is None:
                return httpx.Response(404, json={"message": "Blob not found"})
            return httpx.Response(
                200,
                json={"sha": sha, "encoding": "base64", "content": _b64(content)},
            )

        return super().__call__(request)


def test_exclusions_and_language_aware_chunking() -> None:
    assert is_excluded_index_path(".env") is True
    assert is_excluded_index_path("backend/.env.local") is True
    assert is_excluded_index_path("backend/.env.example") is False
    assert is_excluded_index_path("keys/dev.pem") is True
    assert is_excluded_index_path("certs/id_rsa") is True
    assert is_excluded_index_path("config/credentials.json") is True
    assert is_excluded_index_path("frontend/node_modules/react/index.js") is True
    assert is_excluded_index_path("backend/.venv/lib/site.py") is True
    assert is_excluded_index_path("frontend/package-lock.json") is True
    assert is_excluded_index_path("dist/app.min.js") is True
    assert is_excluded_index_path("public/logo.png") is True
    assert is_excluded_index_path("backend/app/services/github.py") is False

    py_src = (
        "import os\n\n"
        "def helper_one():\n"
        "    return 1\n\n"
        "class TokenManager:\n"
        "    def refresh(self):\n"
        "        return 'ok'\n"
    )
    py_chunks = chunk_source_file(py_src, "python")
    symbols = [c.symbol_name for c in py_chunks]
    assert "helper_one" in symbols
    assert "TokenManager" in symbols

    ts_src = (
        "import { useState } from 'react';\n\n"
        "export interface RepoFilter {\n  q: string;\n}\n\n"
        "export function RepoSearchBox() {\n  return null;\n}\n"
    )
    ts_chunks = chunk_source_file(ts_src, "tsx")
    ts_symbols = [c.symbol_name for c in ts_chunks]
    assert "RepoFilter" in ts_symbols
    assert "RepoSearchBox" in ts_symbols

    md_src = "# Overview\nIntro\n\n## Setup\nSteps\n"
    md_chunks = chunk_source_file(md_src, "markdown")
    assert [c.symbol_name for c in md_chunks] == ["Overview", "Setup"]

    # Large Python class (>85 lines) with undecorated methods must split cleanly without int iteration error.
    big_methods = "\n".join(
        f"    def method_{i}(self):\n        return {i}\n" for i in range(45)
    )
    large_py_class = f"class LargeService:\n{big_methods}"
    large_chunks = chunk_source_file(large_py_class, "python")
    assert len(large_chunks) >= 45
    assert any(c.symbol_name == "LargeService.method_0" for c in large_chunks)


def test_incremental_indexing_fts5_search_isolation_and_recovery(
    tmp_path: Path,
) -> None:
    priv_pem = _generate_priv_pem()
    fernet_key = Fernet.generate_key().decode("ascii")
    transport = FakeIndexGitHubTransport()
    client, engine, TestingSessionLocal = _build_client(
        tmp_path,
        github_enabled=True,
        priv_pem=priv_pem,
        fernet_key=fernet_key,
        transport=transport,
    )

    try:
        with client:
            token_a, _ = _register(client, "alice_idx@devrecall.local", "alice_idx")
            token_b, _ = _register(client, "bob_idx@devrecall.local", "bob_idx")

            proj_a = client.post(
                "/api/projects",
                headers=_headers(token_a),
                json={"name": "Payments Core", "technologies": ["Python"]},
            ).json()

            # Create an experience to ensure unlinking/indexing preserves memories.
            exp_a = client.post(
                "/api/experiences",
                headers=_headers(token_a),
                json={
                    "project_id": proj_a["id"],
                    "title": "Keep Experience Across Indexing",
                    "experience_type": "decision",
                    "description": "Code index remains decoupled from Hindsight experiences.",
                },
            ).json()

            auth_url = client.get(
                "/api/github/connect-url", headers=_headers(token_a)
            ).json()["authorize_url"]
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

            # 1. Initial sync indexes 3 valid files and skips 7 excluded files.
            sync1 = client.post(
                f"/api/projects/{proj_a['id']}/code-index/sync",
                headers=_headers(token_a),
                json={"full_reindex": False},
            )
            assert sync1.status_code == 200
            s1 = sync1.json()
            assert s1["status"] == "indexed"
            assert s1["files_indexed"] == 3
            assert s1["files_skipped"] == 7
            assert s1["files_unchanged"] == 0
            assert s1["total_indexed_files"] == 3
            assert s1["total_indexed_chunks"] >= 4
            assert "blob_env" not in transport.fetched_blob_shas

            # Status endpoint matches persisted SQLite counts.
            status_resp = client.get(
                f"/api/projects/{proj_a['id']}/code-index/status",
                headers=_headers(token_a),
            )
            assert status_resp.status_code == 200
            assert status_resp.json()["index_status"] == "indexed"
            assert status_resp.json()["last_indexed_sha"] == "commit_sha_1111111"
            assert status_resp.json()["indexed_files_count"] == 3

            # Indexed files list excludes .env and node_modules.
            files_resp = client.get(
                f"/api/projects/{proj_a['id']}/code-index/files",
                headers=_headers(token_a),
            )
            assert files_resp.status_code == 200
            paths = [f["file_path"] for f in files_resp.json()["items"]]
            assert paths == ["README.md", "frontend/AuthButton.tsx", "src/payments.py"]

            # 2. Second incremental sync skips all unchanged blobs without fetching them.
            transport.fetched_blob_shas.clear()
            sync2 = client.post(
                f"/api/projects/{proj_a['id']}/code-index/sync",
                headers=_headers(token_a),
                json={"full_reindex": False},
            )
            assert sync2.status_code == 200
            s2 = sync2.json()
            assert s2["files_indexed"] == 0
            assert s2["files_unchanged"] == 3
            assert transport.fetched_blob_shas == []

            # 3. FTS5 search finds Python symbol, TS component, and Markdown section; resists syntax punctuation.
            search_py = client.get(
                "/api/code-search?q=retry_payment_charge",
                headers=_headers(token_a),
            )
            assert search_py.status_code == 200
            hits = search_py.json()["items"]
            assert len(hits) >= 1
            assert hits[0]["file_path"] == "src/payments.py"
            assert hits[0]["symbol_name"] == "retry_payment_charge"
            assert hits[0]["branch"] == "main"
            assert hits[0]["commit_sha"] == "commit_sha_1111111"

            # Punctuation/parens query must not trigger SQLite FTS5 syntax error.
            punct_search = client.get(
                "/api/code-search?q=verify_signature(payload)?+-*",
                headers=_headers(token_a),
            )
            assert punct_search.status_code == 200
            assert len(punct_search.json()["items"]) >= 1

            # Excluded secret string must NEVER appear in code search.
            secret_search = client.get(
                "/api/code-search?q=must_never_be_indexed",
                headers=_headers(token_a),
            )
            assert secret_search.status_code == 200
            assert secret_search.json()["total"] == 0

            # 4. Cross-user isolation: Bob sees zero hits and cannot read/sync Alice's project index.
            bob_search = client.get(
                "/api/code-search?q=retry_payment_charge",
                headers=_headers(token_b),
            )
            assert bob_search.status_code == 200
            assert bob_search.json()["total"] == 0
            assert (
                client.get(
                    f"/api/projects/{proj_a['id']}/code-index/status",
                    headers=_headers(token_b),
                ).status_code
                == 404
            )
            assert (
                client.post(
                    f"/api/projects/{proj_a['id']}/code-index/sync",
                    headers=_headers(token_b),
                ).status_code
                == 404
            )

            # 5. Incremental update: modify 1 file blob SHA, remove README.md, verify rate limit recovery.
            transport.head_sha = "commit_sha_2222222"
            transport.blobs_by_sha["blob_py_2"] = (
                "def refund_payment_charge(charge_id: str) -> bool:\n"
                "    return charge_id.startswith('ch_')\n"
            )
            transport.tree_entries = [
                {"path": "src/payments.py", "type": "blob", "sha": "blob_py_2", "size": 120},
                {"path": "frontend/AuthButton.tsx", "type": "blob", "sha": "blob_ts_1", "size": 190},
            ]
            transport.fail_blobs_rate_limit = True
            failed_sync = client.post(
                f"/api/projects/{proj_a['id']}/code-index/sync",
                headers=_headers(token_a),
                json={"full_reindex": False},
            )
            assert failed_sync.status_code == 429
            partial_status = client.get(
                f"/api/projects/{proj_a['id']}/code-index/status",
                headers=_headers(token_a),
            ).json()
            assert partial_status["index_status"] == "partial_error"
            assert partial_status["last_error"] is not None

            # Recover when rate limit clears.
            transport.fail_blobs_rate_limit = False
            transport.fetched_blob_shas.clear()
            recovered = client.post(
                f"/api/projects/{proj_a['id']}/code-index/sync",
                headers=_headers(token_a),
                json={"full_reindex": False},
            )
            assert recovered.status_code == 200
            rec_body = recovered.json()
            assert rec_body["status"] == "indexed"
            assert rec_body["files_indexed"] == 1
            assert rec_body["files_unchanged"] == 1
            assert rec_body["total_indexed_files"] == 2
            assert transport.fetched_blob_shas == ["blob_py_2"]

            # Removing a file in a normal incremental sync reports files_deleted == 1 cleanly.
            transport.tree_entries = [
                {"path": "src/payments.py", "type": "blob", "sha": "blob_py_2", "size": 120},
            ]
            cleanup_sync = client.post(
                f"/api/projects/{proj_a['id']}/code-index/sync",
                headers=_headers(token_a),
                json={"full_reindex": False},
            )
            assert cleanup_sync.status_code == 200
            assert cleanup_sync.json()["files_deleted"] == 1
            assert cleanup_sync.json()["total_indexed_files"] == 1
            assert (
                client.get(
                    "/api/code-search?q=refund_payment_charge",
                    headers=_headers(token_a),
                ).json()["total"]
                >= 1
            )
            assert (
                client.get(
                    "/api/code-search?q=Architecture",
                    headers=_headers(token_a),
                ).json()["total"]
                == 0
            )

            # 6. Unlinking repository removes FTS5 rows while preserving project & experience.
            assert (
                client.delete(
                    f"/api/projects/{proj_a['id']}/github/link",
                    headers=_headers(token_a),
                ).status_code
                == 204
            )
            assert (
                client.get(
                    "/api/code-search?q=refund_payment_charge",
                    headers=_headers(token_a),
                ).json()["total"]
                == 0
            )
            with TestingSessionLocal() as db:
                fts_count = db.execute(
                    text("SELECT COUNT(*) FROM code_chunks_fts")
                ).scalar_one()
                assert fts_count == 0
            assert (
                client.get(
                    f"/api/experiences/{exp_a['id']}", headers=_headers(token_a)
                ).status_code
                == 200
            )
    finally:
        engine.dispose()
