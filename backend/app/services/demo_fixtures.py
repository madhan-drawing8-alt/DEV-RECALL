"""Deterministic synthetic dataset and local PR fixtures for the isolated demo workspace."""

from __future__ import annotations

import hashlib
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from app.core.exceptions import AppError
from app.models.github import GitHubRepositoryLink
from app.schemas.pull_request import (
    PullRequestChangedFile,
    PullRequestDetailResponse,
    PullRequestListResponse,
    PullRequestSummary,
)
from fastapi import status

DEMO_NAMESPACE = uuid.UUID("7e4c51e0-8a11-4c2b-9f1a-3d8a22002026")
DEMO_DEFAULT_PASSWORD = "DemoWorkspace!2026"
DEMO_FIXTURE_NOTICE = (
    "Synthetic Local Demo Fixture — Generated locally for demonstration only. "
    "Not fetched from the GitHub API."
)

DEMO_BASE_TIME = datetime(2026, 11, 10, 9, 0, 0, tzinfo=timezone.utc)


def demo_uuid(key: str) -> str:
    """Return a deterministic UUID string for a fixed synthetic demo entity key."""
    return str(uuid.uuid5(DEMO_NAMESPACE, key))


# Deterministic User IDs
ALEX_USER_ID = demo_uuid("user:alex_rivera_demo")
PRIYA_USER_ID = demo_uuid("user:priya_nair_demo")

# Deterministic Project IDs
PROJ_AUTH_ID = demo_uuid("project:auth-gateway")
PROJ_PAYMENTS_ID = demo_uuid("project:payments-worker")
PROJ_SEARCH_ID = demo_uuid("project:search-service")

# Deterministic Engineering Experience IDs (10 realistic lessons)
EXP_AUTH_RACE_ID = demo_uuid("exp:auth-refresh-race")
EXP_AUTH_HMAC_ID = demo_uuid("exp:auth-hmac-middleware")
EXP_AUTH_RS256_DECISION_ID = demo_uuid("exp:auth-rs256-decision")
EXP_AUTH_PKCE_LIMITATION_ID = demo_uuid("exp:auth-pkce-proxy-limitation")
EXP_PAY_IDEMPOTENCY_ID = demo_uuid("exp:pay-idempotency-keys")
EXP_PAY_RECONCILE_ID = demo_uuid("exp:pay-batch-reconcile")
EXP_PAY_DLQ_DECISION_ID = demo_uuid("exp:pay-dlq-throttle-decision")
EXP_SEARCH_SHA_SYNC_ID = demo_uuid("exp:search-sha-incremental")
EXP_SEARCH_FTS5_QUOTING_ID = demo_uuid("exp:search-fts5-hyphen-bug")
EXP_SEARCH_LATENCY_CAP_ID = demo_uuid("exp:search-hybrid-latency-cap")

# Deterministic AgentRun IDs (5 runs covering REUSE, ADAPT, CREATE, and all outcomes)
RUN_AUTH_REUSE_ID = demo_uuid("run:auth-hmac-reuse")
RUN_PAY_ADAPT_ID = demo_uuid("run:pay-reconcile-adapt")
RUN_AUTH_CREATE_ID = demo_uuid("run:auth-wasm-sandbox-create")
RUN_AUTH_REJECTED_ID = demo_uuid("run:auth-pkce-proxy-rejected")
RUN_SEARCH_REUSE_ID = demo_uuid("run:search-fts5-quoting-reuse")

# Deterministic Local Demo Repo Link, File, and Code Chunk IDs (no GitHub API tokens)
LINK_AUTH_ID = demo_uuid("link:demo-local/auth-gateway")
LINK_PAYMENTS_ID = demo_uuid("link:demo-local/payments-worker")
DEMO_AUTH_REPO_ID = -1001
DEMO_PAYMENTS_REPO_ID = -1002

FILE_AUTH_HMAC_ID = demo_uuid("file:auth-gateway/src/middleware/hmac.py")
FILE_AUTH_LOCK_ID = demo_uuid("file:auth-gateway/src/auth/refresh_lock.py")
FILE_PAY_IDEMPOTENCY_ID = demo_uuid("file:payments-worker/src/worker/idempotency.py")

CHUNK_AUTH_HMAC_ID = demo_uuid("chunk:verify_hmac_signature")
CHUNK_AUTH_LOCK_ID = demo_uuid("chunk:acquire_refresh_lock")
CHUNK_PAY_IDEMPOTENCY_ID = demo_uuid("chunk:claim_idempotent_charge")

# Strict allowlists used by cleanup so only deterministic demo records are ever removed
DEMO_USER_IDS = frozenset({ALEX_USER_ID, PRIYA_USER_ID})
DEMO_PROJECT_IDS = frozenset({PROJ_AUTH_ID, PROJ_PAYMENTS_ID, PROJ_SEARCH_ID})
DEMO_EXPERIENCE_IDS = frozenset(
    {
        EXP_AUTH_RACE_ID,
        EXP_AUTH_HMAC_ID,
        EXP_AUTH_RS256_DECISION_ID,
        EXP_AUTH_PKCE_LIMITATION_ID,
        EXP_PAY_IDEMPOTENCY_ID,
        EXP_PAY_RECONCILE_ID,
        EXP_PAY_DLQ_DECISION_ID,
        EXP_SEARCH_SHA_SYNC_ID,
        EXP_SEARCH_FTS5_QUOTING_ID,
        EXP_SEARCH_LATENCY_CAP_ID,
    }
)
DEMO_RUN_IDS = frozenset(
    {
        RUN_AUTH_REUSE_ID,
        RUN_PAY_ADAPT_ID,
        RUN_AUTH_CREATE_ID,
        RUN_AUTH_REJECTED_ID,
        RUN_SEARCH_REUSE_ID,
    }
)
DEMO_LINK_IDS = frozenset({LINK_AUTH_ID, LINK_PAYMENTS_ID})
DEMO_FILE_IDS = frozenset(
    {FILE_AUTH_HMAC_ID, FILE_AUTH_LOCK_ID, FILE_PAY_IDEMPOTENCY_ID}
)
DEMO_CHUNK_IDS = frozenset(
    {CHUNK_AUTH_HMAC_ID, CHUNK_AUTH_LOCK_ID, CHUNK_PAY_IDEMPOTENCY_ID}
)


@dataclass(frozen=True)
class DemoUserSpec:
    id: str
    email: str
    username: str
    full_name: str
    role: str = "developer"


@dataclass(frozen=True)
class DemoProjectSpec:
    id: str
    owner_id: str
    name: str
    slug: str
    description: str
    technologies: tuple[str, ...]
    created_offset_days: int


@dataclass(frozen=True)
class DemoExperienceSpec:
    id: str
    project_id: str
    author_id: str
    title: str
    category: Literal["implementation", "bug", "decision", "limitation", "solution"]
    summary: str
    problem_context: str
    implementation_details: str
    technologies: tuple[str, ...]
    verification_status: Literal["unverified", "verified", "deprecated"]
    resolution: str
    source_type: str
    source_ref: str
    created_offset_days: int


@dataclass(frozen=True)
class DemoCodeSpec:
    file_id: str
    chunk_id: str
    link_id: str
    project_id: str
    owner_id: str
    repository_full_name: str
    branch: str
    commit_sha: str
    blob_sha: str
    file_path: str
    symbol_name: str
    chunk_type: str
    language: str
    start_line: int
    end_line: int
    content: str


DEMO_USERS: tuple[DemoUserSpec, ...] = (
    DemoUserSpec(
        id=ALEX_USER_ID,
        email="alex.demo@devrecall.local",
        username="alex_rivera_demo",
        full_name="Alex Rivera [Demo]",
    ),
    DemoUserSpec(
        id=PRIYA_USER_ID,
        email="priya.demo@devrecall.local",
        username="priya_nair_demo",
        full_name="Priya Nair [Demo]",
    ),
)


DEMO_PROJECTS: tuple[DemoProjectSpec, ...] = (
    DemoProjectSpec(
        id=PROJ_AUTH_ID,
        owner_id=ALEX_USER_ID,
        name="Auth Gateway",
        slug="demo-auth-gateway",
        description=(
            "Edge authentication, token issuance, HMAC webhook verification, and "
            "OAuth PKCE gateway protecting internal microservices."
        ),
        technologies=("Python", "FastAPI", "JWT", "Redis", "PostgreSQL"),
        created_offset_days=0,
    ),
    DemoProjectSpec(
        id=PROJ_PAYMENTS_ID,
        owner_id=ALEX_USER_ID,
        name="Payments Worker",
        slug="demo-payments-worker",
        description=(
            "Idempotent charge execution, ledger reconciliation, and dead-letter queue "
            "backfill pipeline for asynchronous billing events."
        ),
        technologies=("Python", "AsyncIO", "PostgreSQL", "Stripe API"),
        created_offset_days=2,
    ),
    DemoProjectSpec(
        id=PROJ_SEARCH_ID,
        owner_id=PRIYA_USER_ID,
        name="Search Service",
        slug="demo-search-service",
        description=(
            "Incremental source-code indexer and hybrid lexical-semantic retrieval "
            "engine backed by SQLite FTS5."
        ),
        technologies=("Python", "SQLite FTS5", "FastAPI", "Vector Search"),
        created_offset_days=4,
    ),
)


DEMO_EXPERIENCES: tuple[DemoExperienceSpec, ...] = (
    DemoExperienceSpec(
        id=EXP_AUTH_RACE_ID,
        project_id=PROJ_AUTH_ID,
        author_id=ALEX_USER_ID,
        title="Token Refresh Race Under Concurrent Mobile Requests",
        category="bug",
        summary=(
            "Simultaneous mobile API bursts with an expired access token triggered "
            "competing refresh rotations, invalidating the second client's session."
        ),
        problem_context=(
            "Mobile dashboard views fire 4 parallel API calls on resume. Without "
            "synchronization around single-use refresh tokens, the first request rotated "
            "the token and the remaining 3 triggered reuse revocation."
        ),
        implementation_details=(
            "Added a Redis NX mutex (`acquire_refresh_lock`) keyed by family_id with a "
            "6-second TTL and short grace-window cache returning the newly issued token "
            "pair to sibling in-flight requests from the same device."
        ),
        technologies=("Python", "FastAPI", "Redis", "JWT"),
        verification_status="verified",
        resolution=(
            "Successfully tested under 200 concurrent mobile resume bursts in staging; "
            "false refresh revocations dropped to zero."
        ),
        source_type="manual",
        source_ref="demo-ticket:AUTH-418",
        created_offset_days=1,
    ),
    DemoExperienceSpec(
        id=EXP_AUTH_HMAC_ID,
        project_id=PROJ_AUTH_ID,
        author_id=ALEX_USER_ID,
        title="Standardized HMAC Webhook Signature Middleware",
        category="implementation",
        summary=(
            "Reusable ASGI middleware verifying SHA-256 webhook signatures against raw "
            "request bytes before FastAPI JSON parsing alters whitespace."
        ),
        problem_context=(
            "Webhook verification failed sporadically after endpoints switched to Pydantic "
            "body re-serialization, while non-constant-time comparisons risked timing leaks."
        ),
        implementation_details=(
            "Buffer raw bytes in middleware via `verify_hmac_signature`, enforce a 300s "
            "timestamp replay window, and validate digests with `hmac.compare_digest`."
        ),
        technologies=("Python", "FastAPI", "HMAC", "Security"),
        verification_status="verified",
        resolution=(
            "[Agent Outcome (successfully_tested) on 2026-11-15] Reused across Stripe "
            "and internal partner webhook endpoints; all replay and skew tests passed."
        ),
        source_type="agent_outcome",
        source_ref=f"agent-run:{RUN_AUTH_REUSE_ID}",
        created_offset_days=3,
    ),
    DemoExperienceSpec(
        id=EXP_AUTH_RS256_DECISION_ID,
        project_id=PROJ_AUTH_ID,
        author_id=ALEX_USER_ID,
        title="Adopt Short-Lived RS256 Access Tokens Over Sticky Sessions",
        category="decision",
        summary=(
            "Selected asymmetric RS256 JWTs with 15-minute expiry and JWKS caching so "
            "downstream gateways validate requests without calling Auth Gateway per hop."
        ),
        problem_context=(
            "Central introspection RPC added 18ms p99 latency on every internal API hop "
            "and created a single point of failure during gateway deploys."
        ),
        implementation_details=(
            "Auth Gateway signs access tokens with a rotated private key while publishing "
            "the public JWKS set. Revocation still hits auth_sessions for refresh flows."
        ),
        technologies=("JWT", "RS256", "FastAPI"),
        verification_status="unverified",
        resolution=(
            "[Agent Outcome (accepted) on 2026-11-16] Architecture decision accepted by "
            "platform security review; canary rollout verification pending."
        ),
        source_type="agent_outcome",
        source_ref=f"agent-run:{RUN_AUTH_CREATE_ID}",
        created_offset_days=5,
    ),
    DemoExperienceSpec(
        id=EXP_AUTH_PKCE_LIMITATION_ID,
        project_id=PROJ_AUTH_ID,
        author_id=ALEX_USER_ID,
        title="Legacy PKCE Redirect Helper Fails Behind Multi-Hop CDN Headers",
        category="limitation",
        summary=(
            "Trusting unvalidated X-Forwarded-Host headers when building PKCE callback "
            "URLs was rejected because CDN spoofing could redirect tokens off-origin."
        ),
        problem_context=(
            "A legacy multi-region CDN rewrote Host headers before reaching FastAPI, "
            "tempting engineers to dynamically derive redirect URIs from request headers."
        ),
        implementation_details=(
            "Explicitly require an allowlisted canonical redirect URI configured per "
            "environment instead of reading X-Forwarded-Host dynamically."
        ),
        technologies=("OAuth2", "PKCE", "Security"),
        verification_status="unverified",
        resolution=(
            "[Agent Outcome (rejected) on 2026-11-17] Dynamic X-Forwarded-Host header "
            "derivation rejected in threat modeling due to host header injection risk."
        ),
        source_type="agent_outcome",
        source_ref=f"agent-run:{RUN_AUTH_REJECTED_ID}",
        created_offset_days=6,
    ),
    DemoExperienceSpec(
        id=EXP_PAY_IDEMPOTENCY_ID,
        project_id=PROJ_PAYMENTS_ID,
        author_id=ALEX_USER_ID,
        title="DB-Backed Idempotency Ledger Prevents Double Charges on Retries",
        category="solution",
        summary=(
            "Persisting an idempotency state record before calling Stripe ensures worker "
            "crash recovery or exponential retries never double-bill a customer."
        ),
        problem_context=(
            "Worker pods killed after HTTP charge creation but before queue ACK re-ran "
            "the job on restart, charging invoices twice when retries lacked keys."
        ),
        implementation_details=(
            "Insert a unique `(tenant_id, idempotency_key)` row inside SQLite/PostgreSQL "
            "via `claim_idempotent_charge`, forward the key as Stripe's `Idempotency-Key`, "
            "and record the external charge ID upon completion."
        ),
        technologies=("Python", "AsyncIO", "PostgreSQL", "Stripe API"),
        verification_status="verified",
        resolution=(
            "Successfully tested via simulated SIGKILL fault injection mid-charge; "
            "zero duplicate charges across 500 replayed messages."
        ),
        source_type="manual",
        source_ref="demo-ticket:PAY-209",
        created_offset_days=7,
    ),
    DemoExperienceSpec(
        id=EXP_PAY_RECONCILE_ID,
        project_id=PROJ_PAYMENTS_ID,
        author_id=ALEX_USER_ID,
        title="Batch Ledger Reconciliation Adapted With Row-Level Skip-Locked Chunks",
        category="implementation",
        summary=(
            "Adapted single-worker settlement reconciliation into 200-row SKIP LOCKED "
            "batches to eliminate lock contention across parallel worker replicas."
        ),
        problem_context=(
            "Nightly ledger reconciliation held table-wide scans for 40 seconds while "
            "multiple Payments Worker pods polled overlapping settlement windows."
        ),
        implementation_details=(
            "Modified the original single-cursor reconciliation pattern to partition by "
            "settlement date and claim 200 unsettled records with `FOR UPDATE SKIP LOCKED`."
        ),
        technologies=("Python", "PostgreSQL", "AsyncIO"),
        verification_status="unverified",
        resolution=(
            "[Agent Outcome (modified) on 2026-11-18] Modified batch size from 500 to "
            "200 and added dead-letter fallback; production soak verification pending."
        ),
        source_type="agent_outcome",
        source_ref=f"agent-run:{RUN_PAY_ADAPT_ID}",
        created_offset_days=8,
    ),
    DemoExperienceSpec(
        id=EXP_PAY_DLQ_DECISION_ID,
        project_id=PROJ_PAYMENTS_ID,
        author_id=ALEX_USER_ID,
        title="Rate-Limit Dead-Letter Replay at 50 req/s After PSP Outage Recovery",
        category="decision",
        summary=(
            "Decided to pace dead-letter queue drain workers with a token-bucket cap "
            "so recovery bursts do not trigger downstream 429 rate-limit cascades."
        ),
        problem_context=(
            "Unthrottled DLQ drains flooded the upstream payment gateway immediately after "
            "an outage resolved, causing renewed circuit-breaker trips."
        ),
        implementation_details=(
            "Configured an async token bucket of 50 req/s with jittered retry intervals "
            "during DLQ drain windows."
        ),
        technologies=("Python", "AsyncIO", "Rate Limiting"),
        verification_status="unverified",
        resolution=(
            "Accepted for staged rollout; telemetry alerts added for queue age > 15m."
        ),
        source_type="manual",
        source_ref="demo-adr:PAY-014",
        created_offset_days=9,
    ),
    DemoExperienceSpec(
        id=EXP_SEARCH_SHA_SYNC_ID,
        project_id=PROJ_SEARCH_ID,
        author_id=PRIYA_USER_ID,
        title="Incremental FTS5 Re-Indexing Using Git Blob SHA Digests",
        category="solution",
        summary=(
            "Comparing Git blob SHAs skips unchanged repository files during sync, "
            "cutting re-index duration and preserving SQLite FTS5 stability."
        ),
        problem_context=(
            "Full repository scans rebuilt thousands of untouched chunks on single-file "
            "commits, wasting API rate limit and causing transient index gaps."
        ),
        implementation_details=(
            "Store `blob_sha` per `IndexedRepositoryFile` and only fetch/re-chunk files "
            "whose SHA changed, then prune deleted paths and stale FTS5 rows."
        ),
        technologies=("Python", "SQLite FTS5", "Indexing"),
        verification_status="verified",
        resolution=(
            "Successfully tested on 113-file repository: incremental sync skipped 113 "
            "unchanged files cleanly with 0 duplicate chunks."
        ),
        source_type="manual",
        source_ref="demo-ticket:SRCH-102",
        created_offset_days=10,
    ),
    DemoExperienceSpec(
        id=EXP_SEARCH_FTS5_QUOTING_ID,
        project_id=PROJ_SEARCH_ID,
        author_id=PRIYA_USER_ID,
        title="Quote Hyphenated Identifiers in SQLite FTS5 MATCH Queries",
        category="bug",
        summary=(
            "Unquoted tokens with hyphens or colons in SQLite FTS5 MATCH expressions are "
            "parsed as column negation operators and raise OperationalError."
        ),
        problem_context=(
            "Searching for identifiers like `oauth-callback` or `devrecall-demo` failed "
            "because FTS5 interpreted `-callback` as NOT column `callback`."
        ),
        implementation_details=(
            "Normalize user queries through regex word extraction, wrap every alphanumeric "
            "token in double quotes, and combine terms with safe OR/AND FTS5 clauses."
        ),
        technologies=("Python", "SQLite FTS5", "Search"),
        verification_status="verified",
        resolution=(
            "[Agent Outcome (successfully_tested) on 2026-11-19] Verified with hyphenated, "
            "colon-separated, and punctuation-heavy code search queries."
        ),
        source_type="agent_outcome",
        source_ref=f"agent-run:{RUN_SEARCH_REUSE_ID}",
        created_offset_days=11,
    ),
    DemoExperienceSpec(
        id=EXP_SEARCH_LATENCY_CAP_ID,
        project_id=PROJ_SEARCH_ID,
        author_id=PRIYA_USER_ID,
        title="Cap Synchronous Query Expansion Latency at 250ms Budget",
        category="limitation",
        summary=(
            "Interactive search must gracefully degrade to deterministic FTS5 lexical "
            "matches whenever semantic expansion exceeds 250ms."
        ),
        problem_context=(
            "Blocking search responses on slow external embedding calls degrades developer "
            "keyboard navigation in the Ctrl+K search modal."
        ),
        implementation_details=(
            "Enforce a 250ms timeout around semantic expansion and return FTS5 lexical "
            "results immediately with an explicit fallback notice."
        ),
        technologies=("FastAPI", "SQLite FTS5", "Search"),
        verification_status="unverified",
        resolution=(
            "Accepted budget constraint for Ctrl+K universal search responsiveness."
        ),
        source_type="manual",
        source_ref="demo-adr:SRCH-009",
        created_offset_days=12,
    ),
)


DEMO_CODE_FIXTURES: tuple[DemoCodeSpec, ...] = (
    DemoCodeSpec(
        file_id=FILE_AUTH_HMAC_ID,
        chunk_id=CHUNK_AUTH_HMAC_ID,
        link_id=LINK_AUTH_ID,
        project_id=PROJ_AUTH_ID,
        owner_id=ALEX_USER_ID,
        repository_full_name="demo-local/auth-gateway",
        branch="main",
        commit_sha="demo1111aaaa2222bbbb3333cccc4444dddd0001",
        blob_sha="blob1111aaaa2222bbbb3333cccc4444dddd0001",
        file_path="src/middleware/hmac.py",
        symbol_name="verify_hmac_signature",
        chunk_type="function",
        language="python",
        start_line=12,
        end_line=31,
        content=(
            "def verify_hmac_signature(raw_body: bytes, timestamp_header: str, "
            "signature_header: str, secret: str) -> bool:\n"
            "    \"\"\"Verify webhook HMAC-SHA256 digest over raw bytes with replay guard.\"\"\"\n"
            "    ts = int(timestamp_header)\n"
            "    if abs(int(time.time()) - ts) > 300:\n"
            "        return False\n"
            "    signed_payload = f\"{ts}.\".encode(\"utf-8\") + raw_body\n"
            "    expected = hmac.new(secret.encode(\"utf-8\"), signed_payload, hashlib.sha256).hexdigest()\n"
            "    return hmac.compare_digest(expected, signature_header.strip())"
        ),
    ),
    DemoCodeSpec(
        file_id=FILE_AUTH_LOCK_ID,
        chunk_id=CHUNK_AUTH_LOCK_ID,
        link_id=LINK_AUTH_ID,
        project_id=PROJ_AUTH_ID,
        owner_id=ALEX_USER_ID,
        repository_full_name="demo-local/auth-gateway",
        branch="main",
        commit_sha="demo1111aaaa2222bbbb3333cccc4444dddd0001",
        blob_sha="blob2222aaaa2222bbbb3333cccc4444dddd0002",
        file_path="src/auth/refresh_lock.py",
        symbol_name="acquire_refresh_lock",
        chunk_type="function",
        language="python",
        start_line=8,
        end_line=22,
        content=(
            "async def acquire_refresh_lock(redis_client, family_id: str, ttl_seconds: int = 6) -> bool:\n"
            "    \"\"\"Serialize concurrent mobile refresh rotations using an NX lock.\"\"\"\n"
            "    lock_key = f\"auth:refresh-lock:{family_id}\"\n"
            "    acquired = await redis_client.set(lock_key, \"locked\", nx=True, ex=ttl_seconds)\n"
            "    return bool(acquired)"
        ),
    ),
    DemoCodeSpec(
        file_id=FILE_PAY_IDEMPOTENCY_ID,
        chunk_id=CHUNK_PAY_IDEMPOTENCY_ID,
        link_id=LINK_PAYMENTS_ID,
        project_id=PROJ_PAYMENTS_ID,
        owner_id=ALEX_USER_ID,
        repository_full_name="demo-local/payments-worker",
        branch="main",
        commit_sha="demo2222aaaa2222bbbb3333cccc4444dddd0002",
        blob_sha="blob3333aaaa2222bbbb3333cccc4444dddd0003",
        file_path="src/worker/idempotency.py",
        symbol_name="claim_idempotent_charge",
        chunk_type="function",
        language="python",
        start_line=15,
        end_line=34,
        content=(
            "def claim_idempotent_charge(db: Session, tenant_id: str, idempotency_key: str) -> bool:\n"
            "    \"\"\"Claim a unique idempotency ledger entry before charging Stripe.\"\"\"\n"
            "    stmt = insert(PaymentIdempotencyKey).values(\n"
            "        tenant_id=tenant_id,\n"
            "        idempotency_key=idempotency_key,\n"
            "        status=\"in_progress\",\n"
            "    )\n"
            "    return db.execute(stmt.on_conflict_do_nothing()).rowcount == 1"
        ),
    ),
)


def build_demo_agent_runs() -> list[dict[str, Any]]:
    """Build deterministic AgentRun seed payloads strictly referencing seeded experiences."""
    return [
        {
            "id": RUN_AUTH_REUSE_ID,
            "owner_id": ALEX_USER_ID,
            "project_id": PROJ_AUTH_ID,
            "problem_statement": (
                "Partner webhook verification fails intermittently after switching endpoints "
                "to Pydantic models and needs replay protection."
            ),
            "problem_context": "FastAPI gateway receiving signed JSON webhooks behind an API proxy.",
            "technologies": ["Python", "FastAPI", "HMAC", "Security"],
            "problem_understanding_json": {
                "summary": "Webhook endpoint breaks HMAC verification because parsed JSON differs from raw payload bytes.",
                "core_goal": "Verify SHA-256 HMAC signatures against raw request bytes with replay protection.",
                "key_constraints": [
                    "Must read raw body bytes before FastAPI model parsing",
                    "Use constant-time comparison and bounded timestamp skew",
                ],
                "search_query_used": "HMAC webhook signature raw bytes FastAPI middleware",
            },
            "recalled_experience_ids": [EXP_AUTH_HMAC_ID],
            "recall_status": "ok",
            "recall_error": None,
            "retrieved_code_chunks_json": [
                {
                    "chunk_id": CHUNK_AUTH_HMAC_ID,
                    "project_id": PROJ_AUTH_ID,
                    "project_name": "Auth Gateway",
                    "repository_full_name": "demo-local/auth-gateway",
                    "branch": "main",
                    "commit_sha": "demo1111aaaa2222bbbb3333cccc4444dddd0001",
                    "file_path": "src/middleware/hmac.py",
                    "symbol_name": "verify_hmac_signature",
                    "chunk_type": "function",
                    "language": "python",
                    "start_line": 12,
                    "end_line": 31,
                    "content": DEMO_CODE_FIXTURES[0].content,
                    "score": -4.25,
                }
            ],
            "code_evidence_json": [
                {
                    "chunk_id": CHUNK_AUTH_HMAC_ID,
                    "project_id": PROJ_AUTH_ID,
                    "project_name": "Auth Gateway",
                    "repository_full_name": "demo-local/auth-gateway",
                    "branch": "main",
                    "file_path": "src/middleware/hmac.py",
                    "symbol_name": "verify_hmac_signature",
                    "start_line": 12,
                    "end_line": 31,
                    "relevance": "direct_match",
                    "rationale": "Existing verified signature verifier uses raw bytes, 300s skew check, and hmac.compare_digest.",
                }
            ],
            "code_retrieval_status": "ok",
            "code_retrieval_notice": "Grounded in local demo FTS5 sample index.",
            "private_code_consented": False,
            "recommended_action": "REUSE",
            "recommendation": (
                "Reuse the verified Standardized HMAC Webhook Signature Middleware (`verify_hmac_signature`) "
                "from Auth Gateway so raw request bytes are hashed prior to Pydantic serialization."
            ),
            "reasoning": (
                "An existing verified implementation in Auth Gateway already solves raw-body hashing, "
                "300-second replay timestamp validation, and constant-time comparison with staging test proof."
            ),
            "risks_and_limitations": [
                "Ensure downstream middleware does not consume the ASGI receive stream twice without buffering.",
                "Reject missing or non-integer timestamp headers with HTTP 400 before comparison.",
            ],
            "evidence_json": [
                {
                    "experience_id": EXP_AUTH_HMAC_ID,
                    "experience_title": "Standardized HMAC Webhook Signature Middleware",
                    "project_name": "Auth Gateway",
                    "experience_type": "implementation",
                    "verification_status": "verified",
                    "relevance": "direct_match",
                    "rationale": "Verified pattern using raw body bytes and hmac.compare_digest for webhook verification.",
                }
            ],
            "confidence": "high",
            "confidence_reason": "Direct verified implementation match plus matching indexed source helper.",
            "llm_provider": "demo_fixture",
            "llm_model": "synthetic-demo-seed",
            "outcome_status": "successfully_tested",
            "outcome_notes": "Reused in partner webhook handler and verified against replay suite.",
            "outcome_recorded_at": DEMO_BASE_TIME + timedelta(days=5),
            "outcome_experience_id": EXP_AUTH_HMAC_ID,
            "offset_days": 5,
        },
        {
            "id": RUN_PAY_ADAPT_ID,
            "owner_id": ALEX_USER_ID,
            "project_id": PROJ_PAYMENTS_ID,
            "problem_statement": (
                "Parallel settlement pods lock the ledger table during nightly batch "
                "reconciliation when two pods scan overlapping invoices."
            ),
            "problem_context": "Running 4 async Payments Worker replicas against PostgreSQL.",
            "technologies": ["Python", "PostgreSQL", "AsyncIO"],
            "problem_understanding_json": {
                "summary": "Multi-replica reconciliation scans collide on overlapping unsettled rows.",
                "core_goal": "Eliminate table-scan lock contention across parallel worker replicas.",
                "key_constraints": [
                    "Must remain idempotent across pod restarts",
                    "Needs bounded transaction duration per batch",
                ],
                "search_query_used": "ledger reconciliation skip locked idempotency worker",
            },
            "recalled_experience_ids": [EXP_PAY_RECONCILE_ID, EXP_PAY_IDEMPOTENCY_ID],
            "recall_status": "ok",
            "recall_error": None,
            "retrieved_code_chunks_json": [
                {
                    "chunk_id": CHUNK_PAY_IDEMPOTENCY_ID,
                    "project_id": PROJ_PAYMENTS_ID,
                    "project_name": "Payments Worker",
                    "repository_full_name": "demo-local/payments-worker",
                    "branch": "main",
                    "commit_sha": "demo2222aaaa2222bbbb3333cccc4444dddd0002",
                    "file_path": "src/worker/idempotency.py",
                    "symbol_name": "claim_idempotent_charge",
                    "chunk_type": "function",
                    "language": "python",
                    "start_line": 15,
                    "end_line": 34,
                    "content": DEMO_CODE_FIXTURES[2].content,
                    "score": -3.1,
                }
            ],
            "code_evidence_json": [
                {
                    "chunk_id": CHUNK_PAY_IDEMPOTENCY_ID,
                    "project_id": PROJ_PAYMENTS_ID,
                    "project_name": "Payments Worker",
                    "repository_full_name": "demo-local/payments-worker",
                    "branch": "main",
                    "file_path": "src/worker/idempotency.py",
                    "symbol_name": "claim_idempotent_charge",
                    "start_line": 15,
                    "end_line": 34,
                    "relevance": "related_pattern",
                    "rationale": "Shows conflict-safe claiming pattern inside PostgreSQL transactions.",
                }
            ],
            "code_retrieval_status": "ok",
            "code_retrieval_notice": "Grounded in local demo FTS5 sample index.",
            "private_code_consented": False,
            "recommended_action": "ADAPT",
            "recommendation": (
                "Adapt the existing batch reconciliation worker to claim 200-row settlement "
                "chunks with `FOR UPDATE SKIP LOCKED`, combining DB-backed idempotency keys."
            ),
            "reasoning": (
                "Previous DB idempotency work prevents duplicate execution, while adapting the "
                "cursor loop to partition by date and skip locked rows removes cross-pod blocking."
            ),
            "risks_and_limitations": [
                "Skipped locked rows remain eligible for the next sweep; ensure monitoring tracks stale age.",
                "Unverified modification still requires staging soak validation.",
            ],
            "evidence_json": [
                {
                    "experience_id": EXP_PAY_RECONCILE_ID,
                    "experience_title": "Batch Ledger Reconciliation Adapted With Row-Level Skip-Locked Chunks",
                    "project_name": "Payments Worker",
                    "experience_type": "implementation",
                    "verification_status": "unverified",
                    "relevance": "direct_match",
                    "rationale": "Addresses parallel pod settlement locking with bounded SKIP LOCKED batches.",
                },
                {
                    "experience_id": EXP_PAY_IDEMPOTENCY_ID,
                    "experience_title": "DB-Backed Idempotency Ledger Prevents Double Charges on Retries",
                    "project_name": "Payments Worker",
                    "experience_type": "solution",
                    "verification_status": "verified",
                    "relevance": "partial_match",
                    "rationale": "Verified conflict-safe ledger claim semantics protect retries.",
                },
            ],
            "confidence": "medium",
            "confidence_reason": "Combines a verified idempotency pattern with an unverified batching adaptation.",
            "llm_provider": "demo_fixture",
            "llm_model": "synthetic-demo-seed",
            "outcome_status": "modified",
            "outcome_notes": "Adjusted batch chunk size to 200 rows; staging soak test scheduled.",
            "outcome_recorded_at": DEMO_BASE_TIME + timedelta(days=8),
            "outcome_experience_id": EXP_PAY_RECONCILE_ID,
            "offset_days": 8,
        },
        {
            "id": RUN_AUTH_CREATE_ID,
            "owner_id": ALEX_USER_ID,
            "project_id": PROJ_AUTH_ID,
            "problem_statement": (
                "Enforce per-tenant WebAssembly plugin CPU/memory quotas when executing "
                "custom customer claim-enrichment scripts inside Auth Gateway."
            ),
            "problem_context": "New enterprise extensibility feature with zero prior platform precedent.",
            "technologies": ["WebAssembly", "Python", "Auth Gateway"],
            "problem_understanding_json": {
                "summary": "Need deterministic resource sandboxing for untrusted tenant Wasm scripts.",
                "core_goal": "Isolate per-tenant claim transforms with hard memory and fuel quotas.",
                "key_constraints": [
                    "Must cap execution latency below 15ms per token mint",
                    "Zero prior WebAssembly sandbox memories exist in project history",
                ],
                "search_query_used": "WebAssembly plugin tenant quota CPU memory sandbox",
            },
            "recalled_experience_ids": [],
            "recall_status": "ok",
            "recall_error": None,
            "retrieved_code_chunks_json": [],
            "code_evidence_json": [],
            "code_retrieval_status": "no_matches",
            "code_retrieval_notice": "No indexed repository chunks matched WebAssembly sandbox keywords.",
            "private_code_consented": False,
            "recommended_action": "CREATE",
            "recommendation": (
                "Create a new isolated Wasmtime fuel/memory-limited worker pool design with "
                "strict timeouts and document the architecture decision before production rollout."
            ),
            "reasoning": (
                "No existing engineering memories or indexed code cover WebAssembly tenant "
                "sandboxing in Auth Gateway, so an original architecture is required."
            ),
            "risks_and_limitations": [
                "No historical team precedent available; add circuit breakers before GA.",
                "Cold module compilation can violate token issuance SLA unless pre-compiled.",
            ],
            "evidence_json": [],
            "confidence": "low",
            "confidence_reason": "No matching historical engineering memories were retrieved.",
            "llm_provider": "demo_fixture",
            "llm_model": "synthetic-demo-seed",
            "outcome_status": "accepted",
            "outcome_notes": "Accepted initial architecture spike; security verification pending.",
            "outcome_recorded_at": DEMO_BASE_TIME + timedelta(days=9),
            "outcome_experience_id": EXP_AUTH_RS256_DECISION_ID,
            "offset_days": 9,
        },
        {
            "id": RUN_AUTH_REJECTED_ID,
            "owner_id": ALEX_USER_ID,
            "project_id": PROJ_AUTH_ID,
            "problem_statement": (
                "Dynamically construct OAuth PKCE redirect URLs from X-Forwarded-Host "
                "behind a multi-region legacy CDN."
            ),
            "problem_context": "Customers hit redirect mismatch errors across regional aliases.",
            "technologies": ["OAuth2", "PKCE", "CDN", "Security"],
            "problem_understanding_json": {
                "summary": "Evaluating whether dynamic X-Forwarded-Host header inspection is safe for OAuth redirects.",
                "core_goal": "Support regional callback URLs without opening redirect spoofing.",
                "key_constraints": ["Untrusted external headers cannot control redirect_uri"],
                "search_query_used": "PKCE redirect URI X-Forwarded-Host CDN proxy",
            },
            "recalled_experience_ids": [EXP_AUTH_PKCE_LIMITATION_ID],
            "recall_status": "ok",
            "recall_error": None,
            "retrieved_code_chunks_json": [],
            "code_evidence_json": [],
            "code_retrieval_status": "no_matches",
            "code_retrieval_notice": "No matching indexed chunks for proxy redirect logic.",
            "private_code_consented": False,
            "recommended_action": "ADAPT",
            "recommendation": (
                "Use an explicit per-tenant redirect URI allowlist instead of trusting dynamic "
                "X-Forwarded-Host headers from upstream proxies."
            ),
            "reasoning": (
                "Cautionary limitation record warns against trusting unvalidated proxy headers; "
                "developer rejected header-based derivation in favor of strict allowlists."
            ),
            "risks_and_limitations": [
                "Allowing unverified X-Forwarded-Host enables authorization code interception.",
            ],
            "evidence_json": [
                {
                    "experience_id": EXP_AUTH_PKCE_LIMITATION_ID,
                    "experience_title": "Legacy PKCE Redirect Helper Fails Behind Multi-Hop CDN Headers",
                    "project_name": "Auth Gateway",
                    "experience_type": "limitation",
                    "verification_status": "unverified",
                    "relevance": "cautionary",
                    "rationale": "Documents rejected header-trust approach and security limitation.",
                }
            ],
            "confidence": "medium",
            "confidence_reason": "Grounded in explicit cautionary limitation record.",
            "llm_provider": "demo_fixture",
            "llm_model": "synthetic-demo-seed",
            "outcome_status": "rejected",
            "outcome_notes": "Rejected X-Forwarded-Host header shortcut after threat review.",
            "outcome_recorded_at": DEMO_BASE_TIME + timedelta(days=10),
            "outcome_experience_id": EXP_AUTH_PKCE_LIMITATION_ID,
            "offset_days": 10,
        },
        {
            "id": RUN_SEARCH_REUSE_ID,
            "owner_id": PRIYA_USER_ID,
            "project_id": PROJ_SEARCH_ID,
            "problem_statement": (
                "Code search crashes with SQLite OperationalError when developers query "
                "hyphenated symbols like oauth-callback or rate-limit."
            ),
            "problem_context": "Universal Search bar passing raw query strings directly to FTS5 MATCH.",
            "technologies": ["Python", "SQLite FTS5", "Search"],
            "problem_understanding_json": {
                "summary": "Hyphenated query tokens trigger FTS5 column-exclusion syntax errors.",
                "core_goal": "Safely sanitize and quote query tokens before executing MATCH.",
                "key_constraints": ["Must preserve BM25 ranking without SQL syntax failures"],
                "search_query_used": "SQLite FTS5 hyphenated identifier OperationalError quote",
            },
            "recalled_experience_ids": [EXP_SEARCH_FTS5_QUOTING_ID],
            "recall_status": "ok",
            "recall_error": None,
            "retrieved_code_chunks_json": [],
            "code_evidence_json": [],
            "code_retrieval_status": "no_matches",
            "code_retrieval_notice": "No indexed chunks linked to Search Service.",
            "private_code_consented": False,
            "recommended_action": "REUSE",
            "recommendation": (
                "Reuse the verified FTS5 identifier quoting sanitizer so hyphenated tokens "
                "are extracted via `[A-Za-z0-9_]+` and quoted before MATCH execution."
            ),
            "reasoning": (
                "Verified bug fix in Search Service resolves the exact FTS5 OperationalError "
                "pattern with documented test confirmation."
            ),
            "risks_and_limitations": [
                "Fallback substring filter should remain for special-character edge cases.",
            ],
            "evidence_json": [
                {
                    "experience_id": EXP_SEARCH_FTS5_QUOTING_ID,
                    "experience_title": "Quote Hyphenated Identifiers in SQLite FTS5 MATCH Queries",
                    "project_name": "Search Service",
                    "experience_type": "bug",
                    "verification_status": "verified",
                    "relevance": "direct_match",
                    "rationale": "Verified token quoting solution for hyphenated FTS5 queries.",
                }
            ],
            "confidence": "high",
            "confidence_reason": "Exact verified bug resolution match in Search Service.",
            "llm_provider": "demo_fixture",
            "llm_model": "synthetic-demo-seed",
            "outcome_status": "successfully_tested",
            "outcome_notes": "Verified token quoting sanitizer in Universal Search suite.",
            "outcome_recorded_at": DEMO_BASE_TIME + timedelta(days=11),
            "outcome_experience_id": EXP_SEARCH_FTS5_QUOTING_ID,
            "offset_days": 11,
        },
    ]


# Synthetic local demo PR fixtures (NEVER fetched from live GitHub API)
DEMO_PRS_BY_PROJECT: dict[str, list[dict[str, Any]]] = {
    PROJ_AUTH_ID: [
        {
            "number": 101,
            "title": "Harden HMAC webhook middleware against body re-read truncation",
            "state": "open",
            "draft": False,
            "author_login": "alex-rivera-demo",
            "head_ref": "fix/hmac-raw-body-buffer",
            "base_ref": "main",
            "body": (
                "Buffers raw ASGI request body bytes prior to Pydantic validation and "
                "enforces 300s timestamp replay window via `verify_hmac_signature`.\n\n"
                "[Local Demo PR Fixture — not synced with GitHub]"
            ),
            "created_offset_days": 12,
            "updated_offset_days": 13,
            "merged_at": None,
            "changed_files": [
                PullRequestChangedFile(
                    filename="src/middleware/hmac.py",
                    status="modified",
                    additions=14,
                    deletions=4,
                    changes=18,
                    patch_preview=(
                        "@@ -12,9 +12,19 @@\n"
                        "-def verify_hmac_signature(payload: dict, sig: str, secret: str) -> bool:\n"
                        "-    serialized = json.dumps(payload).encode('utf-8')\n"
                        "-    expected = hmac.new(secret.encode(), serialized, hashlib.sha256).hexdigest()\n"
                        "-    return expected == sig\n"
                        "+def verify_hmac_signature(raw_body: bytes, timestamp_header: str, signature_header: str, secret: str) -> bool:\n"
                        "+    ts = int(timestamp_header)\n"
                        "+    if abs(int(time.time()) - ts) > 300:\n"
                        "+        return False\n"
                        "+    signed_payload = f\"{ts}.\".encode(\"utf-8\") + raw_body\n"
                        "+    expected = hmac.new(secret.encode(\"utf-8\"), signed_payload, hashlib.sha256).hexdigest()\n"
                        "+    return hmac.compare_digest(expected, signature_header.strip())\n"
                    ),
                ),
                PullRequestChangedFile(
                    filename="tests/test_hmac_middleware.py",
                    status="added",
                    additions=26,
                    deletions=0,
                    changes=26,
                    patch_preview=(
                        "@@ -0,0 +1,12 @@\n"
                        "+def test_hmac_rejects_expired_replay_timestamp():\n"
                        "+    stale_ts = str(int(time.time()) - 900)\n"
                        "+    assert verify_hmac_signature(b'{\"ok\":true}', stale_ts, 'bad', 'secret') is False\n"
                    ),
                ),
            ],
        },
        {
            "number": 102,
            "title": "Add Redis mutex lock around concurrent mobile refresh rotations",
            "state": "closed",
            "draft": False,
            "author_login": "alex-rivera-demo",
            "head_ref": "feat/redis-refresh-lock",
            "base_ref": "main",
            "body": (
                "Prevents mobile burst refresh races by coordinating single-use token rotation "
                "behind Redis NX locks.\n\n[Local Demo PR Fixture — not synced with GitHub]"
            ),
            "created_offset_days": 9,
            "updated_offset_days": 10,
            "merged_at": DEMO_BASE_TIME + timedelta(days=10),
            "changed_files": [
                PullRequestChangedFile(
                    filename="src/auth/refresh_lock.py",
                    status="added",
                    additions=22,
                    deletions=0,
                    changes=22,
                    patch_preview=(
                        "@@ -0,0 +1,8 @@\n"
                        "+async def acquire_refresh_lock(redis_client, family_id: str, ttl_seconds: int = 6) -> bool:\n"
                        "+    lock_key = f\"auth:refresh-lock:{family_id}\"\n"
                        "+    acquired = await redis_client.set(lock_key, \"locked\", nx=True, ex=ttl_seconds)\n"
                        "+    return bool(acquired)\n"
                    ),
                )
            ],
        },
    ],
    PROJ_PAYMENTS_ID: [
        {
            "number": 204,
            "title": "Claim idempotency key ledger row before Stripe charge execution",
            "state": "open",
            "draft": False,
            "author_login": "alex-rivera-demo",
            "head_ref": "fix/payment-idempotency-claim",
            "base_ref": "main",
            "body": (
                "Avoids duplicate customer charges on worker crash/restart by claiming an "
                "idempotency ledger key before calling Stripe.\n\n"
                "[Local Demo PR Fixture — not synced with GitHub]"
            ),
            "created_offset_days": 11,
            "updated_offset_days": 12,
            "merged_at": None,
            "changed_files": [
                PullRequestChangedFile(
                    filename="src/worker/idempotency.py",
                    status="modified",
                    additions=12,
                    deletions=3,
                    changes=15,
                    patch_preview=(
                        "@@ -15,7 +15,16 @@\n"
                        " def claim_idempotent_charge(db: Session, tenant_id: str, idempotency_key: str) -> bool:\n"
                        "+    stmt = insert(PaymentIdempotencyKey).values(\n"
                        "+        tenant_id=tenant_id,\n"
                        "+        idempotency_key=idempotency_key,\n"
                        "+        status=\"in_progress\",\n"
                        "+    )\n"
                        "+    return db.execute(stmt.on_conflict_do_nothing()).rowcount == 1\n"
                    ),
                )
            ],
        }
    ],
}


def is_demo_fixture_link(link: GitHubRepositoryLink | None) -> bool:
    """Return True only for explicit local demo repository fixtures (never real GitHub links)."""
    if link is None:
        return False
    return link.installation_id == 0 and link.github_repo_id < 0


def content_sha256(text_val: str) -> str:
    """Compute SHA-256 hex digest for deterministic demo code chunks."""
    return hashlib.sha256(text_val.encode("utf-8")).hexdigest()


def get_demo_pr_list(
    *,
    link: GitHubRepositoryLink,
    state: str = "open",
    page: int = 1,
    page_size: int = 20,
) -> PullRequestListResponse:
    """Return local synthetic PR fixtures for a demo repository without calling GitHub."""
    normalized_state = state if state in {"open", "closed", "all"} else "open"
    raw_prs = DEMO_PRS_BY_PROJECT.get(link.project_id, [])
    filtered = [
        pr
        for pr in raw_prs
        if normalized_state == "all" or pr["state"] == normalized_state
    ]
    start = (page - 1) * page_size
    sliced = filtered[start : start + page_size]

    items: list[PullRequestSummary] = []
    for pr in sliced:
        body_raw = str(pr["body"]).strip()
        preview = f"{body_raw[:220]}..." if len(body_raw) > 220 else body_raw
        items.append(
            PullRequestSummary(
                number=int(pr["number"]),
                title=str(pr["title"]),
                state=str(pr["state"]),
                draft=bool(pr["draft"]),
                author_login=str(pr["author_login"]),
                head_ref=str(pr["head_ref"]),
                base_ref=str(pr["base_ref"]),
                html_url="",
                created_at=DEMO_BASE_TIME + timedelta(days=int(pr["created_offset_days"])),
                updated_at=DEMO_BASE_TIME + timedelta(days=int(pr["updated_offset_days"])),
                merged_at=pr["merged_at"],
                body_preview=preview,
                is_demo_fixture=True,
            )
        )

    return PullRequestListResponse(
        project_id=link.project_id,
        full_name=link.full_name,
        state_filter=normalized_state,
        items=items,
        page=page,
        page_size=page_size,
        is_demo_fixture=True,
        data_source="synthetic_demo_fixture",
        fixture_notice=DEMO_FIXTURE_NOTICE,
    )


def get_demo_pr_detail(
    *,
    link: GitHubRepositoryLink,
    pr_number: int,
) -> PullRequestDetailResponse:
    """Return a single synthetic demo PR's details & diffs without touching GitHub."""
    for pr in DEMO_PRS_BY_PROJECT.get(link.project_id, []):
        if int(pr["number"]) == pr_number:
            changed_files: list[PullRequestChangedFile] = list(pr["changed_files"])
            return PullRequestDetailResponse(
                project_id=link.project_id,
                full_name=link.full_name,
                is_private=link.is_private,
                number=int(pr["number"]),
                title=str(pr["title"]),
                state=str(pr["state"]),
                draft=bool(pr["draft"]),
                author_login=str(pr["author_login"]),
                head_ref=str(pr["head_ref"]),
                base_ref=str(pr["base_ref"]),
                html_url="",
                body=str(pr["body"]),
                created_at=DEMO_BASE_TIME + timedelta(days=int(pr["created_offset_days"])),
                updated_at=DEMO_BASE_TIME + timedelta(days=int(pr["updated_offset_days"])),
                merged_at=pr["merged_at"],
                additions=sum(f.additions for f in changed_files),
                deletions=sum(f.deletions for f in changed_files),
                changed_files_count=len(changed_files),
                changed_files=changed_files,
                is_demo_fixture=True,
                data_source="synthetic_demo_fixture",
                fixture_notice=DEMO_FIXTURE_NOTICE,
            )

    raise AppError(
        message=f"Demo pull request #{pr_number} was not found for '{link.full_name}'.",
        code="github_not_found",
        status_code=status.HTTP_404_NOT_FOUND,
    )
