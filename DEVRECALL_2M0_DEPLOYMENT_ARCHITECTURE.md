# DEVRECALL — Phase 2M.0: Deployment Architecture Plan (Render)

> **Milestone Status:** Phase 2M.0 — Signed Off (Architecture Approved; **no Render services, production GitHub App, or backup buckets have been provisioned yet**)  
> **Target Platform:** Render (Static Site + Paid Single-Instance Web Service with Persistent Disk, managed via `render.yaml` Blueprint)  
> **Tagline:** *"Your team's experience. Every developer's advantage."*

---

## Classification Key Used Throughout This Document

Every technical statement in this plan is explicitly tagged as one of:
- **[Confirmed by source inspection]** — Directly verified in DEVRECALL repository source files, configs, schemas, or read-only checks.
- **[Confirmed architecture decision]** — Approved v1 deployment decision (**planned only; not yet provisioned**).
- **[Recommended architecture]** — Proposed Render deployment design, service topology, or operational hardening derived from inspected behavior and official Render platform constraints.
- **[Requires live verification]** — External or runtime behavior (e.g., Render build under Python 3.12, live `onrender.com` staging smoke tests) that must be verified during 2M.1–2M.3 before production sign-off.

---

## 1. Executive Summary

- **Viability Verdict:** **YES — Architecturally Viable with Targeted Pre-Launch Hardening.** **[Confirmed by source inspection / Recommended architecture]**
- DEVRECALL's current architecture maps naturally to a two-service Render topology:
  1. **Render Static Site** serving the Vite-built React 19 SPA (`frontend/dist`) globally over HTTPS with SPA fallback rewrites (`/* -> /index.html`). **[Recommended architecture]**
  2. **Render Paid Web Service (Single Instance, `1` worker)** running FastAPI + Uvicorn + the in-process `HindsightSyncWorker`, backed by a **Render Persistent Disk** mounted at `/var/data` storing `devrecall.db` (`sqlite:////var/data/devrecall.db`). **[Recommended architecture]**
- **Why this fits without immediate PostgreSQL rewrites:**
  - DEVRECALL already uses SQLite as its single source of truth, runs idempotent additive migrations (`0001`–`0019`) inside FastAPI's `lifespan` (`init_db()`), processes document uploads strictly in memory (`UploadFile` + `io.BytesIO`), mints GitHub installation tokens ephemerally in memory, and uses a durable SQLite outbox (`hindsight_sync_jobs` + `sync_revision` + lease expiration) to recover Hindsight synchronization across restarts. **[Confirmed by source inspection]**
  - Render Persistent Disks enforce a **single-instance ceiling** and **disable zero-downtime overlapping deploys** (stopping the old container before launching the new container), which inherently protects SQLite against multi-container disk contention while `HindsightSyncWorker` resumes pending/expired-lease outbox work automatically on startup. **[Confirmed by Render docs / Recommended architecture]**
- **Critical Pre-Deployment Blockers Found During Inspection:**
  1. **Uncommitted Phase 6 Codebase:** `HEAD` on `main` is still `19607b4` (Phase 5 Milestone 6); all Phase 6 work (2A–2H, 2K.1–2K.4B) sits uncommitted in the working tree and must be checkpointed before Render builds from Git. **[Confirmed by source inspection]**
  2. **SQLite Concurrency Pragmas Missing:** [session.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/session.py) sets `PRAGMA foreign_keys=ON` but does **not** set `PRAGMA journal_mode=WAL` or `PRAGMA busy_timeout=5000` (`devrecall.db` currently runs in `journal_mode=delete`). Concurrent `HindsightSyncWorker` + API writes risk `database is locked` without WAL. **[Confirmed by source inspection]**
  3. **Production Security Startup Guards Missing:** [config.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/config.py) falls back to a known dev `JWT_SECRET_KEY` string (`"devrecall-local-dev-secret-change-in-production"`) and allows `http://` URLs even when `ENVIRONMENT=production`. **[Confirmed by source inspection]**
  4. **Paid Render Plan Requirement:** Render Persistent Disks are **not available on Render's Free tier**; the backend Web Service requires at least a paid Starter instance + Persistent Disk add-on. **[Confirmed by Render docs]**

---

## 2. Current Architecture Findings

All findings below are **[Confirmed by source inspection]**:

### 2.1 Frontend Build, Dependencies & API Routing
- **Framework & Tooling** ([package.json](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/package.json), [vite.config.ts](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/vite.config.ts)):
  - React `19.0.0`, React Router `7.1.1`, Tailwind CSS `v4.0.0` (`@tailwindcss/vite`), Lucide Icons `0.469.0`, TypeScript `~5.7.2`, Vite `6.0.7`.
  - Build command: `npm run build` (`tsc -b && vite build`), emitting static assets to `frontend/dist/`.
  - Local dev server binds port `5173` (`strictPort: true`).
  - `package.json` pins `"rollup": "npm:@rollup/wasm-node@^4.71.1"` via `overrides` (added for Windows Application Control compatibility). Because `@rollup/wasm-node` is WebAssembly, Linux builds in CI/Render can run it without native binary issues (at slightly slower build speed than native Rollup).
- **Frontend → Backend Communication** ([api.ts](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/services/api.ts#L61-L65)):
  - Reads **build-time** `import.meta.env.VITE_API_BASE_URL` (defaults to `http://127.0.0.1:8000` if unset), trailing slash stripped.
  - Sends JWT access tokens in `Authorization: Bearer <token>` headers stored in browser `localStorage` (`devrecall_access_token`), **not** HTTP cookies. Cross-origin HTTPS requests between a Static Site and Web Service therefore do not depend on third-party/SameSite cookie exceptions.
  - Handles all routes client-side via `BrowserRouter` ([App.tsx](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/App.tsx)), including deep links (`/inbox/:candidateId`, `/projects/:id/repository`, `/projects/:id/pull-requests`, `/settings`, `/reset-password`).

### 2.2 Backend Startup, Dependencies & Routing
- **Runtime & Packages** ([pyproject.toml](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/pyproject.toml), [requirements.txt](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/requirements.txt)):
  - Python `>=3.11` required in `pyproject.toml` (local `.venv` runs `3.15.3`; there is no `.python-version` file in the repository yet).
  - Core dependencies: `fastapi>=0.115.0`, `uvicorn[standard]>=0.32.0`, `sqlalchemy>=2.0.36,<2.1.0`, `pydantic-settings>=2.6.1`, `python-dotenv>=1.0.1`, `hindsight-client>=1.3.2,<2.0.0`, `PyJWT>=2.9.0,<3.0.0`, `cryptography>=44.0.0`, `python-multipart>=0.0.20`, `pypdf>=5.0.0,<8.0.0`, `httpx>=0.28.1`.
- **Entrypoint & API Surface** ([main.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/main.py), [router.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/router.py)):
  - FastAPI application instance is `app.main:app` (built by `create_app()`).
  - Root probe `GET /` returns non-secret service metadata; API routes mount under `API_PREFIX` (`/api`): `health`, `system`, `auth`, `projects`, `experiences`, `search`, `dashboard`, `agent`, `github`, `code-index`, `code-search`, `pull-requests`, `ingestion-candidates`.
  - Health endpoints:
    - `GET /api/health` ([health.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/health.py)) checks SQLite (`SELECT 1`) + non-mutating Hindsight `aget_version()` / `monitoring.get_readiness()`. Returns HTTP `200` if SQLite is connected even when Hindsight is disabled/unreachable, and HTTP `503` if SQLite fails.
    - `GET /api/system/overview` ([system.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/system.py)) queries global counts (`users`, `projects`, `engineering_experiences`). Note: still reports `phase="Phase 1: Foundation"`.
- **CORS** ([main.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/main.py#L73-L79), [config.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/config.py#L79-L82)):
  - `CORSMiddleware` reads comma-separated `CORS_ORIGINS` (defaults to `http://localhost:5173,http://127.0.0.1:5173`) with `allow_credentials=True`, `allow_methods=["*"]`, `allow_headers=["*"]`.

### 2.3 Database, Migrations & Concurrency Assumptions
- **Engine & Pragmas** ([session.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/session.py)):
  - Uses `Settings.database_url` (default `sqlite:///./devrecall.db`), `check_same_thread=False`, and sets `PRAGMA foreign_keys=ON` on connect.
  - Missing: `PRAGMA journal_mode=WAL` and explicit `PRAGMA busy_timeout`. Live local inspection showed `journal_mode: delete`.
  - Module import invokes `validate_runtime_database_settings(settings)`, refusing to boot if `DEMO_MODE=true` targets `devrecall.db` or `DEMO_MODE=false` targets `demo.db` / `demo_*.db`.
  - Note on `resolve_sqlite_file_path` ([config.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/config.py#L16-L37)): `sqlite:////var/data/devrecall.db` parses to `Path("/var/data/devrecall.db")` cleanly and preserves `is_primary_devrecall_db_url(...) == True`.
- **Migrations** ([migrations.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/migrations.py)):
  - `init_db()` runs on every FastAPI startup inside `lifespan`: calls `Base.metadata.create_all(bind=engine)` followed by idempotent additive `run_migrations(engine)` (`0001` through `0019`, including SQLite FTS5 virtual table `code_chunks_fts`, `password_reset_tokens`, `hindsight_sync_jobs`, `ingestion_candidates`, and `metadata_json`).
- **Background Worker Lifecycle** ([main.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/main.py#L32-L58), [hindsight_sync.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/services/hindsight_sync.py)):
  - `HindsightSyncWorker` starts automatically during `lifespan` when `HINDSIGHT_ENABLED=true` and `HINDSIGHT_SYNC_WORKER_ENABLED=true` (suppressed during pytest).
  - Polls `hindsight_sync_jobs` every `HINDSIGHT_SYNC_POLL_INTERVAL_SECONDS` (`15s` default), claims jobs atomically with `locked_by` and `locked_until` (`60s` lease), verifies `sync_revision` against concurrent SQLite updates, applies exponential backoff (`5s`–`300s`, max `6` attempts), and cleanly awaits `sync_worker.stop()` + closes shared async HTTP clients on shutdown.

### 2.4 Security, Integrations, File Handling & Current `.env` Audit
- **Authentication & Recovery** ([security.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/security.py), [auth.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/auth.py), [password_recovery.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/services/password_recovery.py)):
  - Passwords hashed with salted PBKDF2-HMAC-SHA256 (`600,000` iterations).
  - HS256 JWTs bound via `jti` to `auth_sessions` rows (supports explicit logout revocation, password-change other-session revocation, and reset full-session revocation).
  - Password reset tokens stored strictly as SHA-256 hashes; rate limited per-email and per-IP (`request.client.host`).
- **GitHub App Integration** ([github.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/services/github.py), [github.py (routes)](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/github.py)):
  - User OAuth tokens encrypted at rest with Fernet (`GITHUB_TOKEN_ENCRYPTION_KEY`).
  - App private key supports either inline PEM env var (`GITHUB_APP_PRIVATE_KEY` with `\n` normalization) or file path (`GITHUB_APP_PRIVATE_KEY_PATH`).
  - Installation access tokens minted ephemerally in memory via RS256 App JWT and never written to SQLite.
  - OAuth callback uses signed HMAC state + single-use SQLite nonce (`GitHubOAuthState`), redirects return URLs restricted to `CORS_ORIGINS` (or `GITHUB_FRONTEND_RETURN_URL`), and [logging.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/logging.py) attaches `OAuthCallbackLogFilter` to redact `/github/callback?...` query parameters from `uvicorn.access`.
  - GitHub 401 errors translate to HTTP `424` so expired GitHub tokens do not force DEVRECALL logout.
- **Document Uploads** ([document_extract.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/services/document_extract.py)):
  - `.md`, `.txt`, `.pdf` validated (extension, MIME, magic signature `%PDF-` vs binary headers) and extracted **strictly in memory** via `UploadFile.read(...)` + `io.BytesIO` + `pypdf`; zero temporary files written to disk or `frontend/public`.
  - Note: Frontend `UploadDocumentModal` currently hardcodes the default `10.0 MB` upload cap rather than querying backend `DOCUMENT_UPLOAD_MAX_BYTES`.
- **Current Local `backend/.env` Audit (Names/States Only, Zero Values Printed):**
  - **Configured (`[SET]`):** `APP_NAME`, `ENVIRONMENT`, `API_PREFIX`, `HOST`, `PORT`, `DATABASE_URL`, `CORS_ORIGINS`, `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES`, `HINDSIGHT_ENABLED`, `HINDSIGHT_BASE_URL`, `HINDSIGHT_API_KEY`, `HINDSIGHT_RECALL_BUDGET`, `HINDSIGHT_TIMEOUT_SECONDS`, `LLM_ENABLED`, `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `GITHUB_ENABLED`, `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_TOKEN_ENCRYPTION_KEY`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_APP_PRIVATE_KEY_PATH`.
  - **Not set in local `.env` (using defaults):** `GITHUB_FRONTEND_RETURN_URL` (defaults to `http://localhost:5173/settings` — **unsafe for production** if not overridden), `FRONTEND_BASE_URL` (defaults to `http://localhost:5173`), `EMAIL_ENABLED` / `SMTP_*` (disabled by default), `HINDSIGHT_SYNC_WORKER_ENABLED` (defaults `true`), `DOCUMENT_UPLOAD_MAX_BYTES` (`10485760`), `DEMO_MODE` (`false`).

---

## 3. Proposed Deployment Architecture

> **Provisioning Status Notice:** All items below reflect **confirmed v1 architectural decisions** ready for implementation starting in 2M.1/2M.2. As of 2M.0 sign-off, **zero** Render services, persistent disks, production GitHub Apps, or S3/Cloudflare R2 backup buckets have been provisioned.

1. **Infrastructure as Code (`render.yaml` Blueprint):** **[Confirmed architecture decision]**
   - Both the Render Static Site and paid Render Web Service (plus its Persistent Disk definition) will be declared in a repository-root `render.yaml` Blueprint created during 2M.1.
2. **Frontend Service (Render Static Site):** **[Confirmed architecture decision]**
   - Hosts static assets compiled from `frontend/dist` on Render's CDN over managed TLS using default `https://<frontend-service>.onrender.com` domains initially.
   - Configured with SPA Rewrite rule `/* -> /index.html` so direct visits and OAuth/password-reset return URLs resolve cleanly in React Router.
   - Communicates directly with the Backend Web Service URL baked into `VITE_API_BASE_URL` at build time.
3. **Backend + Worker Service (Render Paid Web Service — Single Instance):** **[Confirmed architecture decision]**
   - Paid Render Web Service (Starter or higher, required for Persistent Disk attachment) running **1 instance**, **1 Uvicorn worker** (`--workers 1 --host 0.0.0.0 --port $PORT`), and **1 Hindsight sync worker** (`HindsightSyncWorker` asyncio loop inside the FastAPI lifespan).
   - Exposed initially via its default `https://<backend-service>.onrender.com` domain over Render-managed TLS.
   - Attaches one **Render Persistent Disk** mounted at `/var/data`, with `DATABASE_URL=sqlite:////var/data/devrecall.db`.
4. **External SaaS Integrations (Backend-Only Outbound HTTPS):** **[Confirmed by source inspection / Confirmed architecture decision]**
   - **Hindsight Cloud** (`https://api.hindsight.vectorize.io`): Isolated project memory banks (`devrecall-u-{owner_id}-p-{project_id}`).
   - **Groq API** (`https://api.groq.com/openai/v1`): AI Agent analysis, Knowledge Normalizer, and PR Intelligence.
   - **Dedicated Production GitHub App** (`https://github.com`, `https://api.github.com`): A dedicated production GitHub App will be created during 2M.2 while preserving the existing localhost development GitHub App. Production OAuth callback directly hits Backend (`https://<backend-service>.onrender.com/api/github/callback`) and redirects to Frontend (`https://<frontend-service>.onrender.com/settings`).
   - **SMTP / Password Reset Email (`EMAIL_ENABLED=false`):** Kept explicitly disabled (`false`) for initial v1; password reset endpoints return safe non-enumerating notices until SMTP is adopted later.
   - **Off-Site SQLite Backups (Not Yet Provisioned):** Planned SQLite online backups plus off-site backup export to **S3 or Cloudflare R2** (neither provider is provisioned yet; provider selection and bucket setup happen in 2M.2).

### How This Architecture Avoids SQLite Corruption & Worker Races
- **Single-Container Guarantee:** Render enforces `max 1 instance` and disables overlapping zero-downtime deploys when a Persistent Disk is attached—Render cleanly stops the old container (triggering `lifespan` shutdown -> `sync_worker.stop()`) before starting the replacement container against `/var/data`. **[Confirmed by Render docs & source inspection]**
- **Single-Process Uvicorn (`--workers 1`):** Ensures only one Python process opens SQLite and only one `HindsightSyncWorker` loop runs, avoiding inter-process lock contention and duplicate workers. **[Recommended architecture]**
- **WAL + Busy Timeout Hardening (2M.1 Prerequisite):** Adding `PRAGMA journal_mode=WAL` + `PRAGMA synchronous=NORMAL` + `PRAGMA busy_timeout=5000` in `session.py` allows FastAPI API handlers and `HindsightSyncWorker` coroutines/threads in that single process to interleave reads and writes cleanly without `database is locked`. **[Recommended architecture]**
- **Outbox Revision & Lease Guards:** `HindsightSyncCoordinator` enforces conditional `sync_revision` updates and `60s` job leases so restarts or retries never regress Hindsight state behind SQLite. **[Confirmed by source inspection]**

---

## 4. Architecture Diagram

```mermaid
flowchart LR
    User["Developer Browser (HTTPS)"]

    subgraph RenderFrontend["Render Static Site (CDN + Managed TLS)"]
        SPA["React 19 + Vite 6 SPA<br/>(frontend/dist)<br/>Rewrite: /* -> /index.html"]
    end

    subgraph RenderBackend["Render Web Service (Paid Single Instance, --workers 1)"]
        API["FastAPI + Uvicorn<br/>(--host 0.0.0.0 --port $PORT)<br/>OAuth Log Filter + CORS"]
        Worker["HindsightSyncWorker<br/>(Asyncio Outbox Poller)"]
        Disk[("Render Persistent Disk<br/>Mount: /var/data<br/>/var/data/devrecall.db (+ -wal/-shm)<br/>/var/data/backups/")]
    end

    subgraph ExternalSaaS["External Services (Backend HTTPS Only)"]
        Hindsight["Hindsight Cloud<br/>api.hindsight.vectorize.io"]
        Groq["Groq API<br/>api.groq.com/openai/v1"]
        GitHub["GitHub App & OAuth<br/>github.com / api.github.com"]
        SMTP["Optional SMTP Server<br/>(Deferred / Disabled)"]
    end

    User -- "HTTPS Static Assets" --> SPA
    User -- "HTTPS REST + Bearer JWT" --> API
    User -- "GitHub OAuth Redirect" --> GitHub
    GitHub -- "OAuth Callback<br/>/api/github/callback" --> API
    API -- "302 Redirect<br/>/settings?github=..." --> User

    API <-->|"SQLAlchemy + WAL"| Disk
    Worker <-->|"Claim / Lease Jobs"| Disk
    API -- "Async Retain / Recall" --> Hindsight
    Worker -- "Retry / Tombstone Delete" --> Hindsight
    API -- "JSON Completions<br/>(Consent & Redaction Enforced)" --> Groq
    API -- "App JWT + Ephemeral Tokens" --> GitHub
    API -. "Optional Reset Emails" .-> SMTP
```

---

## 5. Render Service Configuration

| Setting | Render Frontend (**Static Site**) **[Confirmed architecture decision]** | Render Backend (**Paid Web Service**) **[Confirmed architecture decision]** |
| :--- | :--- | :--- |
| **Infrastructure as Code** | Declared in `render.yaml` Blueprint | Declared in `render.yaml` Blueprint |
| **Root Directory** | `frontend` | `backend` |
| **Runtime / Tier** | Static Site | Paid Web Service (Starter+ required for Persistent Disk) |
| **Version Pinning** | `.node-version` or `NODE_VERSION` (e.g. `22.x` LTS for Render build) **[Requires live verification]** | Target **Python 3.12** (`backend/.python-version` / `PYTHON_VERSION`), subject to dependency compatibility verification in 2M.1 **[Confirmed architecture decision / Requires live verification]** |
| **Build Command** | `npm ci && npm run build` | `pip install --upgrade pip && pip install -r requirements.txt` |
| **Publish / Start Command** | Publish directory: `dist` | `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1` |
| **Scaling / Instances** | Global CDN (auto-managed) | **1 instance strictly**, **1 Uvicorn worker**, **1 Hindsight sync worker** |
| **Zero-Downtime Deploys** | Automatic (CDN atomic swap) | Disabled by Render when Persistent Disk is attached |
| **Routing / Health Check** | Rewrite Rule: `/*` → `/index.html` (`Rewrite`) | Health Check Path: `/api/health` |
| **Persistent Disk** | None | Mount Path: `/var/data` (e.g., `1 GB`–`5 GB` SSD — **not yet provisioned**) |
| **Public Domains / TLS** | Default `onrender.com` managed HTTPS (`https://<frontend-service>.onrender.com`) initially | Default `onrender.com` managed HTTPS (`https://<backend-service>.onrender.com`) initially |

> **Pre-Deploy Note on Proxy Headers:** Uvicorn behind Render's TLS reverse proxy should include `--proxy-headers` (`--forwarded-allow-ips='*'`) **only** after verifying FastAPI/rate-limit IP extraction logic handles `X-Forwarded-For` safely without letting untrusted clients spoof rate limits. **[Recommended architecture]**

---

## 6. Environment Variable Checklist (Names Only — Never Values)

### 6.1 Frontend Service (Render Static Site — Build-Time)
| Variable Name | Mandatory? | Notes |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | **Mandatory** | HTTPS origin of Render Backend Web Service (no trailing slash). Triggers rebuild when changed. |
| `NODE_VERSION` | Recommended | Pin Node LTS runtime for deterministic Rollup WASM + Vite builds. |

### 6.2 Backend Service (Render Web Service — Mandatory Runtime)
| Variable Name | Mandatory? | Production Requirement / Source Check |
| :--- | :--- | :--- |
| `ENVIRONMENT` | **Mandatory** | Set to `production`. Requires startup guard implementation in 2M.1. |
| `APP_NAME` | Optional | e.g., `DEVRECALL API`. |
| `APP_VERSION` | Optional | Sync with release version (`0.2.0` or `1.0.0`). |
| `API_PREFIX` | Mandatory (default `/api`) | Must stay `/api` to match frontend client paths. |
| `DATABASE_URL` | **Mandatory** | `sqlite:////var/data/devrecall.db` (4 slashes for `/var/data/devrecall.db` on Persistent Disk). |
| `DEMO_MODE` | **Mandatory** | Must be `false` (runtime guard rejects `devrecall.db` if `true`). |
| `CORS_ORIGINS` | **Mandatory** | Exact HTTPS origin of Render Frontend Static Site (comma-separated if custom domain + `.onrender.com`). No `*`, no `http://`. |
| `JWT_SECRET_KEY` | **Mandatory Secret** | Fresh, high-entropy random secret (`>= 32` chars). Must differ from dev `.env` and fallback constant. |
| `JWT_ALGORITHM` | Mandatory (default `HS256`) | Must be `HS256` ([security.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/security.py#L83)). |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Optional (default `1440`) | Session token TTL in minutes. |
| `HINDSIGHT_ENABLED` | **Mandatory** | `true` for persistent memory; `false` degrades cleanly to SQLite-only. |
| `HINDSIGHT_BASE_URL` | **Mandatory if enabled** | `https://api.hindsight.vectorize.io`. |
| `HINDSIGHT_API_KEY` | **Mandatory Secret** | Hindsight Cloud bearer token (Render Secret env var). |
| `HINDSIGHT_RECALL_BUDGET` | Optional (`low`) | `low`, `mid`, or `high`. |
| `HINDSIGHT_TIMEOUT_SECONDS` | Optional (`10`) | Bounded `> 0` and `<= 300`. |
| `HINDSIGHT_SYNC_WORKER_ENABLED` | Mandatory (`true`) | Enables background outbox retry worker. |
| `HINDSIGHT_SYNC_POLL_INTERVAL_SECONDS` | Optional (`15`) | Poller interval (`0.1`–`3600`). |
| `HINDSIGHT_SYNC_MAX_ATTEMPTS` | Optional (`6`) | Max retries before marking job `failed`. |
| `HINDSIGHT_SYNC_BASE_BACKOFF_SECONDS` | Optional (`5`) | Base backoff delay. |
| `HINDSIGHT_SYNC_MAX_BACKOFF_SECONDS` | Optional (`300`) | Max backoff delay. |
| `HINDSIGHT_SYNC_LEASE_SECONDS` | Optional (`60`) | Job lock lease duration. |
| `LLM_ENABLED` | **Mandatory** | `true` for AI Agent, Normalizer, PR Intelligence. |
| `LLM_PROVIDER` | **Mandatory if enabled** | `groq` (or `openai_compatible`). |
| `LLM_BASE_URL` | **Mandatory if enabled** | `https://api.groq.com/openai/v1` (HTTPS required). |
| `LLM_API_KEY` | **Mandatory Secret** | Groq API key (Render Secret env var). |
| `LLM_MODEL` | **Mandatory if enabled** | Verified JSON-capable model (e.g., `openai/gpt-oss-120b`). |
| `LLM_TIMEOUT_SECONDS` / `LLM_TEMPERATURE` / `LLM_MAX_TOKENS` | Optional | Defaults `30`, `0.2`, `1600`. |
| `GITHUB_ENABLED` | **Mandatory if GitHub used** | `true` to enable GitHub OAuth, explorer, code index, PRs. |
| `GITHUB_APP_ID` / `GITHUB_APP_SLUG` / `GITHUB_CLIENT_ID` | **Mandatory if GitHub enabled** | From **dedicated production GitHub App** provisioned in 2M.2 (**preserving existing development App**; production App not yet provisioned). **[Confirmed architecture decision]** |
| `GITHUB_CLIENT_SECRET` | **Mandatory Secret** | Production GitHub App OAuth client secret (Render Secret). |
| `GITHUB_APP_PRIVATE_KEY` *(or `GITHUB_APP_PRIVATE_KEY_PATH`)* | **Mandatory Secret** | **Recommended on Render:** Use inline `GITHUB_APP_PRIVATE_KEY` (supports `\n`) or Render **Secret File** (`/etc/secrets/github-app.pem`) — do **not** put PEM keys inside public repo or unencrypted backups. |
| `GITHUB_TOKEN_ENCRYPTION_KEY` | **Mandatory Secret** | Production Fernet key (rotated separately from local dev key). |
| `GITHUB_OAUTH_REDIRECT_URI` | **Mandatory if GitHub enabled** | `https://<backend-service>.onrender.com/api/github/callback` (must match production GitHub App Callback URL verbatim!). |
| `GITHUB_FRONTEND_RETURN_URL` | **Mandatory if GitHub enabled** | `https://<frontend-service>.onrender.com/settings` (**must override localhost default**!). |
| `DOCUMENT_UPLOAD_MAX_BYTES` | Optional (`10485760`) | Max upload size (`1024`–`52428800`). |
| `DOCUMENT_EXTRACTED_MAX_CHARS` / `DOCUMENT_PDF_MAX_PAGES` | Optional (`40000` / `100`) | Extraction caps. |
| `PYTHON_VERSION` | Recommended (`3.12`) | Target **Python 3.12** (`3.12.x`) via `backend/.python-version` / `PYTHON_VERSION`, subject to dependency compatibility verification in 2M.1. |

### 6.3 Optional Settings (Transactional Email / Password Reset — Deferred for Initial v1)
| Variable Name | Mandatory? | Notes |
| :--- | :--- | :--- |
| `EMAIL_ENABLED` | **Keep `false` for v1** | Confirmed v1 decision: keep `EMAIL_ENABLED=false`; no SMTP provider provisioned. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_USE_TLS`, `EMAIL_FROM` | Required only if `EMAIL_ENABLED=true` | Password reset endpoints return safe non-enumerating notices when disabled. |
| `FRONTEND_BASE_URL` | Required if `EMAIL_ENABLED=true` | Set to `https://<frontend-domain>` so reset email links point to production SPA. |
| `PASSWORD_RESET_TOKEN_EXPIRE_MINUTES`, `PASSWORD_RESET_RATE_LIMIT_*` | Optional | Defaults: `30` min, `5` attempts / `900` s. |

---

## 7. Persistent Storage, Backups & Recovery

### 7.1 What Lives Where
- **Render Persistent Disk (`/var/data`):**
  - `/var/data/devrecall.db` (authoritative SQLite database)
  - `/var/data/devrecall.db-wal` and `/var/data/devrecall.db-shm` (once WAL mode is enabled)
  - `/var/data/backups/` (timestamped atomic SQLite backup snapshots, optional local retention)
- **Ephemeral Container / Render Secret Store (NOT on DB disk, NEVER publicly exposed):**
  - Render Environment Secrets (`JWT_SECRET_KEY`, `GITHUB_TOKEN_ENCRYPTION_KEY`, `GITHUB_CLIENT_SECRET`, `HINDSIGHT_API_KEY`, `LLM_API_KEY`) and optional Secret File `/etc/secrets/github-app.pem`.
  - Uploaded `.md`/`.txt`/`.pdf` files are **never written to disk** (processed strictly in memory via `UploadFile` + `io.BytesIO`), so no document upload directory needs persistence or cleanup. **[Confirmed by source inspection]**
  - `demo.db` must **never** be seeded or exposed in production (`DEMO_MODE=false`).

### 7.2 SQLite Backup & Restore Strategy **[Confirmed architecture decision]**
- **Backup Strategy (Why simple `cp` is unsafe):** Copying a live SQLite database under WAL mode using plain `cp` can tear transactions or miss `-wal` frames. Use SQLite's online backup API (`sqlite3 /var/data/devrecall.db ".backup '/var/data/backups/devrecall-YYYYMMDDTHHMMSSZ.db'"`) or Python `sqlite3.Connection.backup()`, compressed (`gzip`), and exported off-site to **S3 or Cloudflare R2** so backups survive persistent disk or service loss. **Provisioning Status:** Neither S3 nor Cloudflare R2 is provisioned yet — object-storage provider selection, bucket creation, and backup scheduling occur during 2M.2.
- **Note on Render Disk Snapshots:** Render manages volume snapshots for paid persistent disks, **however**, filesystem-level snapshots alone should be supplemented with `sqlite3 .backup` dumps off-disk so recovery is portable across Render regions or future PostgreSQL migration (2K.7). **[Requires verification on Render tier]**
- **Restore Procedure:**
  1. Temporarily suspend writes or scale/pause traffic (or stop backend service briefly in maintenance mode).
  2. Verify backup integrity: `sqlite3 backup.db "PRAGMA integrity_check;"` -> `ok`.
  3. Replace `/var/data/devrecall.db` (and remove stale `-wal`/`-shm` sidecars while the process is stopped).
  4. Start the backend service (`init_db()` runs safe idempotent migrations and `HindsightSyncWorker` reconciles pending outbox items).
  5. Verify `GET /api/health` returns `database: "connected"` and test login + experience list.
- **Note on Key Rotation Dependency:** If `GITHUB_TOKEN_ENCRYPTION_KEY` is rotated or lost during restore, existing encrypted `github_connections` rows will fail decryption gracefully with HTTP `424` (`github_token_corrupted`) and ask users to reconnect GitHub without logging them out of DEVRECALL. **[Confirmed by source inspection]**

### 7.3 Restart, Instance Replacement & Outbox Recovery
- **Container Restart / Redeploy:** Render stops the running container (`SIGTERM`), `lifespan` stops `HindsightSyncWorker` and closes HTTP clients cleanly, then starts the new container mounting `/var/data`. `init_db()` runs `Base.metadata.create_all` + idempotent `run_migrations` (`0001`–`0019`), preserving all user data. **[Confirmed by source inspection / Render docs]**
- **Interrupted Sync Jobs:** Any `hindsight_sync_jobs` row left in `processing` due to an abrupt crash has a `locked_until` lease (`60s` default). After lease expiry, `HindsightSyncCoordinator.claim_next_due_job` reclaims it automatically, checks `sync_revision` against SQLite, and converges Hindsight Cloud without duplicating memories or overwriting newer edits. **[Confirmed by source inspection]**

---

## 8. Security Requirements

1. **Strong Cryptographic Secrets (Separate from Local Dev):**
   - Generate fresh production values for `JWT_SECRET_KEY` (`>= 32` random bytes), `GITHUB_TOKEN_ENCRYPTION_KEY` (fresh Fernet key), and rotate any local secrets before production launch.
   - Enforce startup validation rejecting default/weak `JWT_SECRET_KEY` when `ENVIRONMENT=production`. **[Recommended in 2M.1]**
2. **HTTPS-Only Public Surface & CORS Lockdown:**
   - All public endpoints (`VITE_API_BASE_URL`, `CORS_ORIGINS`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_FRONTEND_RETURN_URL`, `FRONTEND_BASE_URL`) must use `https://` in production.
   - Restrict `CORS_ORIGINS` strictly to the deployed frontend domain(s) (never `*` because `allow_credentials=True` is set).
3. **GitHub App Production Setup:**
   - Use a **dedicated production GitHub App** (or dedicated OAuth callback entry) pointing exclusively to `https://<backend-domain>/api/github/callback`, keeping `Contents: Read-only` and `Pull requests: Read-only` (zero write scopes).
   - Keep `OAuthCallbackLogFilter` active so `code` and `state` query strings never hit Render logs.
4. **LLM & Private Code Guardrails:**
   - Backend-only `LLM_API_KEY` (Groq) and `HINDSIGHT_API_KEY`; never expose keys in `VITE_*` variables.
   - Preserve explicit private-repository LLM disclosure consent checks (`allow_private_code_llm_disclosure`), PR secret path exclusions, regex secret scrubbing (`sanitize_sensitive_text`), and XML prompt-injection tag sanitization.
5. **Upload & Abuse Safeguards:**
   - Keep `DOCUMENT_UPLOAD_MAX_BYTES` bounded (10 MB default), rely on Render ingress timeout/body-size limits, and synchronize frontend/backend limit configuration in 2M.1/2M.2.
   - Keep `proxy-headers` / client-IP parsing explicit if `EMAIL_ENABLED` or future global rate limiting is enabled behind Render's proxy.

---

## 9. Deployment Risks & Mitigations

| Risk / Limitation | Severity | Verified Fact vs. Assumption | Mitigation |
| :--- | :--- | :--- | :--- |
| **Render Free Tier cannot mount Persistent Disks** (ephemeral disk wipes `devrecall.db` on sleep/redeploy) | **Critical** | Verified Render platform constraint | Deploy backend on a **paid Render Web Service + Persistent Disk** (Frontend can stay on Free Static Site). |
| **Persistent Disk locks backend to 1 instance & disables zero-downtime deploys** (brief `~seconds` restart blip on deploys) | **Medium** | Verified Render platform constraint | Acceptable for DEVRECALL v1 single-team launch; run deploys in off-peak windows and keep `lifespan` startup fast; migrate to Render PostgreSQL (2K.7) when HA/multi-instance scaling is needed. |
| **SQLite `delete` journal mode under concurrent API + `HindsightSyncWorker` writes** | **High** | Confirmed by source inspection ([session.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/session.py)) | Enable `PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, and `PRAGMA busy_timeout=5000` in 2M.1 and strictly run `uvicorn --workers 1`. |
| **Python 3.15 local vs Render Python 3.12 runtime** | **Medium** | Confirmed (`3.15.3` locally, no `.python-version` file) | Pin **Python 3.12** via `backend/.python-version` / `PYTHON_VERSION`, verify `requirements.txt` / `pyproject.toml` dependency compatibility under Python 3.12 in 2M.1, and validate clean Render Linux build + full `pytest`. |
| **Local GitHub App points callback to `127.0.0.1:8000` and `GITHUB_FRONTEND_RETURN_URL` defaults to `localhost:5173`** | **High** | Confirmed in [backend/.env](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/.env) & [config.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/config.py#L119-L120) | Create a **dedicated production GitHub App** in 2M.2 (preserving existing dev App) and explicitly set `GITHUB_OAUTH_REDIRECT_URI` + `GITHUB_FRONTEND_RETURN_URL` to HTTPS `onrender.com` URLs. |
| **Build-time `VITE_API_BASE_URL` staleness** | **Low** | Confirmed in [api.ts](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/services/api.ts#L61) | Set `VITE_API_BASE_URL` before first Render Static Site build; trigger manual rebuild whenever backend domain changes. |
| **Render Request Timeout vs Large PDF/LLM Latency** | **Medium** | Assumption / Needs live verification on Render | Backend caps Groq (`30s`), Hindsight (`10s`), GitHub (`15s`), PDF (`100` pages / `40k` chars). Verify live Groq latency under Render ingress limits during 2M.3 staging verification. |
| **Hindsight / Groq Outages & API Quota Costs** | **Medium** | Confirmed graceful fallback in source (`HindsightSyncWorker`, `failed` candidate preservation) | SQLite preserves all records and failed drafts cleanly; monitor Groq/Hindsight usage and `memory_sync` pending/failed metrics. |
| **Unbounded `auth_sessions` / `password_reset_attempts` / completed `hindsight_sync_jobs` growth** | **Low** | Confirmed by schema inspection | Add periodic SQLite maintenance cleanup in future operational phase; minimal impact at v1 scale. |

---

## 10. Ordered Implementation Plan for 2M.1–2M.4

> **Planned vs. Provisioned Status:** All milestones below are **planned implementation steps**. As of 2M.0 sign-off, **zero** Render services, persistent disks, production GitHub Apps, or S3/Cloudflare R2 backup buckets have been provisioned.

### Phase 2M.1 — Repository Checkpoint and Runtime Hardening
1. Create clean Git checkpoint commit(s) of audited Phase 6 code on `main` (excluding `.env`, SQLite `.db`, and temporary artifacts).
2. Update [session.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/session.py) to enable `PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, and `PRAGMA busy_timeout=5000` for file-backed SQLite.
3. Update [config.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/config.py) with `ENVIRONMENT=production` startup validation (reject default/short `JWT_SECRET_KEY` under 32 chars, require `https://` for `CORS_ORIGINS`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_FRONTEND_RETURN_URL`, and `FRONTEND_BASE_URL` when email enabled, validate absolute DB parent dir exists/writable).
4. Expose `document_upload_max_bytes` from `/api/system/overview` (and/or `/api/health`) and consume it dynamically in `UploadDocumentModal`, and surface Dashboard `memory_sync` metrics cleanly.
5. Verify Python 3.12 dependency compatibility (`requirements.txt` + `pyproject.toml`), add `backend/.python-version` (`3.12`), author repository-root `render.yaml` Blueprint (Render Static Site + Paid Web Service with `/var/data` Persistent Disk, `1` instance, `--workers 1`, `1` Hindsight sync worker, `EMAIL_ENABLED=false`), and add targeted tests.

### Phase 2M.2 — Render Infrastructure and External Service Provisioning
1. Provision Render Static Site (`frontend`), Paid Web Service (`backend`), and `/var/data` Persistent Disk via `render.yaml` Blueprint using default `onrender.com` domains initially (`DATABASE_URL=sqlite:////var/data/devrecall.db`).
2. Create a **dedicated production GitHub App** (read-only `Contents` + `Pull requests` permissions) with HTTPS callback `https://<backend-service>.onrender.com/api/github/callback`, preserving the existing development GitHub App.
3. Populate all Render production Secrets (`JWT_SECRET_KEY`, `HINDSIGHT_API_KEY`, `LLM_API_KEY`, production GitHub App credentials/private key/Fernet key, `EMAIL_ENABLED=false`) without touching local `.env` or local `devrecall.db`.
4. Provision off-site SQLite backup storage (**S3 or Cloudflare R2** — neither provider is provisioned yet) and configure SQLite online `.backup` + off-site export job.

### Phase 2M.3 — Staging Deployment and Verification
1. Deploy Backend first on `onrender.com`; confirm `init_db()` initializes `/var/data/devrecall.db` cleanly with migrations `0001`–`0019` and `GET /api/health` reports `database: "connected"`, `hindsight: "connected"`.
2. Deploy Frontend Static Site on `onrender.com` with `VITE_API_BASE_URL` and SPA Rewrite rule `/* -> /index.html`; verify deep-route reload (`/inbox`, `/settings`) and HTTPS CORS.
3. Execute full live staging verification: isolated user registration/PBKDF2 login/logout, GitHub production App OAuth → project linking → code indexing → PR inspection, manual capture + document upload → approval → Hindsight retain/recall, AI Agent dual retrieval → `successfully_tested` outcome, restart recovery, and backup + restore dry run.

### Phase 2M.4 — Production Release and Final Sign-off
1. Complete final verification of live production health, secret hygiene (`DEMO_MODE=false`, `EMAIL_ENABLED=false`), CORS/OAuth HTTPS redirects, WAL health, and off-site backup execution.
2. Issue formal v1 production release sign-off.

---

## 11. Final Readiness Assessment (2M.0 Sign-Off Baseline)

- **Architecture Readiness:** **Signed off (2M.0)** — Ready to execute **Phase 2M.1 (Repository Checkpoint and Runtime Hardening)**.
- **Confirmed Planned Architecture Decisions (None Provisioned Yet):**

| Decision Area | Confirmed Planned Baseline | Provisioned Yet? |
| :--- | :--- | :--- |
| **Hosting Platform** | Render | No |
| **Frontend Service** | Render Static Site | No |
| **Backend Service** | Render Paid Web Service | No |
| **Database** | SQLite on Render Persistent Disk (`/var/data/devrecall.db`) | No |
| **Runtime Concurrency** | 1 backend instance, 1 Uvicorn worker, 1 Hindsight sync worker | No |
| **Infrastructure as Code** | Repository `render.yaml` Blueprint | No |
| **Public URLs** | Default `onrender.com` domains initially | No |
| **GitHub App** | Dedicated production GitHub App (preserve existing dev App) | No |
| **Python Version** | Target Python 3.12 (subject to 2M.1 dependency compatibility verification) | Pending check |
| **Email / SMTP** | Keep `EMAIL_ENABLED=false` for initial v1 | N/A (`false`) |
| **SQLite Backups** | SQLite online `.backup` + off-site export to S3 or Cloudflare R2 | No (neither provider provisioned) |
