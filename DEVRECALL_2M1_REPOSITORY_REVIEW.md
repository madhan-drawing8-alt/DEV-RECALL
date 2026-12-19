# DEVRECALL — Phase 2M.1: Repository Review & Runtime Hardening Plan

> **Milestone Status:** Phase 2M.1 Preparation — Strictly Read-Only Audit & Implementation Planning  
> **Safety Confirmation:** No source files staged, committed, modified, or deleted; no `.env`, secrets, or SQLite databases modified.

---

## 1. Git State and `HEAD`

- **Repository:** `C:\Users\kolam\.gemini\antigravity\scratch\devrecall`
- **Current Branch:** `main` tracking `origin/main`
- **Current `HEAD`:** `19607b4 Complete Phase 5 Milestone 6 - Pull Request Intelligence`
- **Staged Index (`git diff --cached`):** Empty (`0` staged files)
- **Uncommitted Changes:** `54` modified tracked files and `55` untracked files (`git status -uall --short`), representing Phase 6 (2A–2H, 2K.1–2K.4B) plus `DEVRECALL_2M0_DEPLOYMENT_ARCHITECTURE.md` and `DEVRECALL_2M1_REPOSITORY_REVIEW.md`.

---

## 2. Complete Modified / Untracked File Inventory

### A. Application Source Files to Preserve

#### Modified Backend Files (`28` files)
- [.gitignore](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/.gitignore) — Added `!.env.demo.example` exception while preserving `.env`, `.env.*`, `*.db`, `dist/`, `node_modules/`, `.venv/`.
- [backend/.env.example](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/.env.example) — Documented non-secret placeholders for sync worker, password recovery/SMTP, isolated demo mode, and document upload limits.
- [backend/requirements.txt](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/requirements.txt) — Added `python-multipart>=0.0.20` and `pypdf>=5.0.0,<8.0.0`.
- [backend/app/api/deps.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/deps.py), [router.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/router.py), [serializers.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/serializers.py) — Ingestion dependencies, `/ingestion-candidates` router wiring, provenance/experience serializers.
- [backend/app/api/routes/auth.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/auth.py), [dashboard.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/dashboard.py), [experiences.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/experiences.py), [health.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/health.py), [projects.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/projects.py) — Profile `PATCH /api/auth/me`, password recovery routes, dashboard `memory_sync` stats, outbox-backed experience/project CRUD & cleanup, `demo_mode` on `/api/health`.
- [backend/app/core/config.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/config.py) — Outbox worker, SMTP, `DEMO_*`, and `DOCUMENT_*` settings + demo DB isolation helpers.
- [backend/app/db/migrations.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/migrations.py), [session.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/session.py) — Additive migrations `0016`–`0019` and runtime `validate_runtime_database_settings`.
- [backend/app/main.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/main.py) — Lifespan initialization for `EmailDeliveryService` and `HindsightSyncWorker`.
- [backend/app/models/__init__.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/models/__init__.py), [experience.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/models/experience.py), [user.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/models/user.py) — Registered new ORM models, `sync_revision`, provenance columns (`source_url`, `external_id`, `content_hash`, `metadata_json`), and `password_reset_tokens` relation.
- [backend/app/schemas/auth.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/schemas/auth.py), [dashboard.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/schemas/dashboard.py), [experience.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/schemas/experience.py), [github.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/schemas/github.py), [health.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/schemas/health.py), [pull_request.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/schemas/pull_request.py) — Phase 6 schema additions.
- [backend/app/services/agent.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/services/agent.py), [github.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/services/github.py), [hindsight.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/services/hindsight.py), [pull_request.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/services/pull_request.py) — Outbox coordination, error classification, demo PR fixtures, and Hindsight reliability hooks.

#### Untracked Backend Source Files (`16` files)
- `backend/.env.demo.example` — Non-secret isolated demo workspace env template.
- `backend/app/api/routes/ingestion.py` — Candidate CRUD, approve/reject, and document upload routes.
- `backend/app/models/hindsight_sync_job.py`, `ingestion.py`, `password_reset.py` — Outbox, ingestion candidate, and password-reset ORM models.
- `backend/app/schemas/ingestion.py` — `DocumentProvenance`, `NormalizedExperienceDraft`, candidate response schemas.
- `backend/app/scripts/__init__.py`, `seed_demo.py` — Isolated demo workspace CLI (`demo.db` only).
- `backend/app/services/demo_fixtures.py`, `demo_seed.py`, `document_extract.py`, `email.py`, `hindsight_sync.py`, `ingestion.py`, `normalizer.py`, `password_recovery.py` — Core Phase 6 backend services.

#### Modified Frontend Files (`26` files)
- `frontend/package.json`, `frontend/package-lock.json` — Added Vitest/Testing Library devDependencies and `@rollup/wasm-node` override.
- `frontend/src/App.tsx`, `frontend/src/contexts/AuthContext.tsx`, `frontend/src/services/api.ts`, `frontend/src/types/api.ts` — Phase 6 routes, profile update context, ingestion/upload/recovery API clients & types.
- `frontend/src/components/agent/AgentAnalysisView.tsx`, `AgentOutcomePanel.tsx`
- `frontend/src/components/experiences/ExperienceDetailModal.tsx`
- `frontend/src/components/github/GitHubConnectionCard.tsx`
- `frontend/src/components/layout/AppLayout.tsx`, `Sidebar.tsx`
- `frontend/src/components/ui/ConfirmDialog.tsx`, `ExperienceBadges.tsx`, `StatusBadge.tsx`
- `frontend/src/pages/AgentPage.tsx`, `DashboardPage.tsx`, `LoginPage.tsx`, `MemoriesPage.tsx`, `ProjectDetailPage.tsx`, `ProjectsPage.tsx`, `PullRequestIntelligencePage.tsx`, `RegisterPage.tsx`, `RepositoryExplorerPage.tsx`, `SearchPage.tsx`, `SettingsPage.tsx`.

#### Untracked Frontend Source Files (`28` files: `vitest.config.ts` + `27` under `frontend/src/`)
- `frontend/vitest.config.ts`
- `frontend/src/components/dashboard/`: `CompactSystemHealth.tsx`, `ConnectedWorkspacePanel.tsx`, `EngineeringActivityFeed.tsx`, `MemoryLifecycleHero.tsx`, `MissionMetricsGrid.tsx`, `QuickActionsPanel.tsx`
- `frontend/src/components/experiences/ExperienceMemoryCard.tsx`
- `frontend/src/components/ingestion/`: `CaptureKnowledgeModal.tsx`, `UploadDocumentModal.tsx`
- `frontend/src/components/layout/AccountMenu.tsx`
- `frontend/src/components/pullRequests/`: `CreatePRKnowledgeDraftModal.tsx`, `DiffPatchViewer.tsx`, `PullRequestDiffTab.tsx`, `PullRequestSummaryTab.tsx`
- `frontend/src/components/search/UniversalSearchModal.tsx`
- `frontend/src/components/settings/ChangePasswordCard.tsx`
- `frontend/src/components/ui/`: `Breadcrumbs.tsx`, `PasswordInput.tsx`, `UserAvatar.tsx`
- `frontend/src/pages/`: `CandidateReviewPage.tsx`, `ForgotPasswordPage.tsx`, `KnowledgeInboxPage.tsx`, `ProfilePage.tsx`, `ResetPasswordPage.tsx`
- `frontend/src/utils/`: `documentUpload.ts`, `recentHistory.ts`, `statusLabels.ts`

### B. Tests and Documentation to Preserve
- `backend/tests/test_demo_workspace.py`
- `backend/tests/test_document_upload.py`
- `backend/tests/test_hindsight_sync_reliability.py`
- `backend/tests/test_ingestion_candidates.py`
- `backend/tests/test_password_recovery.py`
- `backend/tests/test_profile.py`
- `frontend/tests/documentUpload.test.tsx`
- `frontend/tests/knowledgeInbox.test.tsx`
- `frontend/tests/setup.ts`

### C. Generated Files That Should Not Be Committed
Verified **excluded by `.gitignore`** and not appearing as untracked/staged in `git status`:
- `frontend/dist/` (`index.html`, `assets/index-*.js`, `assets/index-*.css`) — Vite build output.
- `frontend/node_modules/` — npm dependencies.
- `backend/.venv/` — Local Python virtual environment.
- `backend/__pycache__/`, `backend/.pytest_cache/` — Python bytecode and pytest cache.

### D. Local Secrets and Databases That Must Remain Excluded
Verified **ignored via `git status --ignored -s`** (`!!`) and **absent from `git ls-files` & `git diff --cached`**:
- `backend/.env` (`!!`) — Local runtime secrets (Hindsight, Groq, GitHub App, JWT).
- `frontend/.env` (`!!`) — Local Vite API URL override.
- `backend/devrecall.db` (`!!`) — Local SQLite database.
- `backend/demo.db` (`!!`) — Local synthetic demo SQLite database.
- **Private Keys / Certificates:** Zero `.pem` or `.key` files exist inside the repository directory tree. *(Hardening note: `.gitignore` does not currently include `*.pem` or `*.key` rules; adding them prevents accidental future staging if a key is ever placed inside the workspace.)*

### E. Unexpected / Decision-Required Files
1. [DEVRECALL_2M0_DEPLOYMENT_ARCHITECTURE.md](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/DEVRECALL_2M0_DEPLOYMENT_ARCHITECTURE.md) and `DEVRECALL_2M1_REPOSITORY_REVIEW.md` (at repo root) — Planning/audit Markdown reports created during 2M.0/2M.1. **Decision needed:** Keep committed at repo root (or under `docs/`) vs. exclude from the Phase 6 application checkpoint commit.
2. `frontend/package.json` & `frontend/package-lock.json` — Contains `"rollup": "npm:@rollup/wasm-node@^4.71.1"` override added to bypass Windows Application Control blocking native `rollup.win32-x64-msvc.node`. **Decision needed:** Keep `@rollup/wasm-node` for cross-OS contributor compatibility (works on Render Linux too, with minor build-time overhead).
3. `backend/pyproject.toml` vs `backend/requirements.txt` — `python-multipart>=0.0.20` and `pypdf>=5.0.0,<8.0.0` are in `requirements.txt` (which Render installs) but missing from `pyproject.toml` `[project].dependencies` (and `pyproject.toml` still says `version = "0.1.0"`, Phase 1 description). **Decision needed:** Sync `pyproject.toml` dependencies in 2M.1.
4. `README.md` — Still describes Phase 5 in its header while Phase 6 features are uncommitted. **Decision needed:** Update `README.md` before or immediately after the Phase 6 checkpoint.

---

## 3. Secret and Database Exclusion Audit

- **`git ls-files | Select-String "\.env|\.pem|\.key|\.db|sqlite|secret"`** returned only `backend/.env.example` and `frontend/.env.example` (both placeholder templates with zero real credentials).
- **`git diff --cached --name-only`** returned empty (zero staged files).
- **`git status --ignored -s`** confirmed `backend/.env`, `frontend/.env`, `backend/devrecall.db`, `backend/demo.db`, `frontend/dist/`, and `backend/.pytest_cache/` are properly ignored (`!!`).
- **Repository Safety Result:** **Safe to checkpoint** once decision-required files in Category E are confirmed.

---

## 4. Phase 6 Change Classification

| Phase 6 Milestone | Scope | Primary Files |
| :--- | :--- | :--- |
| **2A — Dashboard Mission Control** | Remember → Recall → Learn → Reuse lifecycle hero, metrics grid, compact system health | `DashboardPage.tsx`, `components/dashboard/*` |
| **2B — AI Agent UX** | Compact agent layout, evidence distinction, collapsible technical details, outcome panel | `AgentPage.tsx`, `AgentAnalysisView.tsx`, `AgentOutcomePanel.tsx` |
| **2C — PR Intelligence UX** | Tabbed summary/diffs viewer, diff navigation, advisory read-only framing | `PullRequestIntelligencePage.tsx`, `PullRequestSummaryTab.tsx`, `PullRequestDiffTab.tsx`, `DiffPatchViewer.tsx` |
| **2D — Human-Friendly Terminology** | Read-Only Access, readable index/sync badges, cleaned Settings labels | `statusLabels.ts`, `SettingsPage.tsx`, `ExperienceBadges.tsx` |
| **2E — Search Discovery & Memory UX** | Mode guides/example chips, outcome legend, rich memory cards | `SearchPage.tsx`, `ExperienceMemoryCard.tsx`, `MemoriesPage.tsx` |
| **2F — Unified UX & Universal Search** | `Ctrl/Cmd+K` universal search modal, breadcrumbs, recent items, simplified sidebar | `UniversalSearchModal.tsx`, `Sidebar.tsx`, `AppLayout.tsx`, `Breadcrumbs.tsx`, `recentHistory.ts` |
| **2G — Auth & Password Recovery** | Forgot/reset/change password, single-use hashed tokens, rate limit, optional SMTP | `password_recovery.py`, `email.py`, `password_reset.py`, `migrations.py` (`0016`), `ForgotPasswordPage.tsx`, `ResetPasswordPage.tsx`, `ChangePasswordCard.tsx`, `test_password_recovery.py` |
| **2H — Profile & Account Management** | Account menu, `GET/PATCH /api/auth/me`, Profile page | `auth.py`, `AccountMenu.tsx`, `ProfilePage.tsx`, `UserAvatar.tsx`, `test_profile.py` |
| **2K.1 — Hindsight Sync Reliability** | `sync_revision`, `hindsight_sync_jobs` outbox, atomic leasing, exponential backoff, worker | `hindsight_sync.py`, `hindsight_sync_job.py`, `migrations.py` (`0017`), `experiences.py`, `projects.py`, `dashboard.py`, `test_hindsight_sync_reliability.py` |
| **2K.2 — Isolated Demo Workspace** | `demo.db` guardrails, deterministic seeder/cleaner, demo PR/Agent fixtures | `demo_fixtures.py`, `demo_seed.py`, `scripts/seed_demo.py`, `.env.demo.example`, `test_demo_workspace.py` |
| **2K.3A/B — Ingestion Candidates & Inbox** | Candidate model, AI normalizer, secret/XML sanitization, PR/manual capture, Inbox & Review UI | `ingestion.py`, `normalizer.py`, `migrations.py` (`0018`), `KnowledgeInboxPage.tsx`, `CandidateReviewPage.tsx`, `CaptureKnowledgeModal.tsx`, `CreatePRKnowledgeDraftModal.tsx`, `test_ingestion_candidates.py`, `knowledgeInbox.test.tsx` |
| **2K.4A/B — Document Upload Integration** | `.md`/`.txt`/`.pdf` in-memory extraction, provenance, duplicate checks, Upload UI | `document_extract.py`, `migrations.py` (`0019`), `UploadDocumentModal.tsx`, `documentUpload.ts`, `test_document_upload.py`, `documentUpload.test.tsx` |

---

## 5. Runtime Hardening Implementation Plan (Items 1–11)

### Items 1–4: SQLite WAL Mode, `busy_timeout=5000`, `synchronous=NORMAL` & Safe Initialization
- **Exact Files:** [backend/app/db/session.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/session.py)
- **Current Behavior:** `_build_engine(database_url)` passes `connect_args={"check_same_thread": False}` and only executes `PRAGMA foreign_keys=ON` on connect. `journal_mode` remains `delete`, `synchronous` defaults to `FULL`, and `PRAGMA busy_timeout` is not explicitly set on the engine connect hook. File parent directories are not automatically created when `DATABASE_URL` uses a custom path (e.g., `/var/data/devrecall.db`).
- **Proposed Behavior:**
  - Determine `sqlite_path = resolve_sqlite_file_path(database_url)`.
  - For file-backed SQLite (`sqlite_path is not None`):
    - Ensure `sqlite_path.parent.mkdir(parents=True, exist_ok=True)` cleanly (wrapping permission failures with an actionable startup `RuntimeError`).
    - Set `connect_args = {"check_same_thread": False, "timeout": 15.0}`.
    - In `@event.listens_for(db_engine, "connect")`: execute `PRAGMA foreign_keys=ON`, `PRAGMA busy_timeout=5000`, `PRAGMA synchronous=NORMAL`, and (on file-backed DBs, guarded on connect or `init_db()`) `PRAGMA journal_mode=WAL`. *(For `:memory:`, skip `journal_mode=WAL` / `mkdir`, keeping `PRAGMA foreign_keys=ON` and `PRAGMA busy_timeout=5000`.)*
- **Tests Needed:** Add tests in `backend/tests/test_health.py` (or a dedicated runtime hardening test file) verifying on a `tmp_path` file-backed engine that `PRAGMA journal_mode == "wal"`, `PRAGMA busy_timeout == 5000`, `PRAGMA synchronous == 1` (`NORMAL`), and `PRAGMA foreign_keys == 1`, plus verifying nested directory creation and `:memory:` safety.
- **Potential Regressions:** Minimal. Under WAL mode, `devrecall.db-wal` and `devrecall.db-shm` sidecar files appear alongside `devrecall.db` (`.gitignore` already ignores `*.db-*`!). Backup procedures must use SQLite's online `.backup` API rather than raw `cp` (documented in 2M.0).

### Items 5–7: Production JWT Secret Length (`>= 32`), Default Secret Rejection & HTTPS URL Validation
- **Exact Files:** [backend/app/core/config.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/config.py), [backend/app/db/session.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/db/session.py) (or [backend/app/main.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/main.py))
- **Current Behavior:** `Settings.jwt_secret_key` defaults to `"devrecall-local-dev-secret-change-in-production"`; `cors_origins`, `github_oauth_redirect_uri`, `github_frontend_return_url`, and `frontend_base_url` accept `http://` and localhost URLs regardless of `ENVIRONMENT`.
- **Proposed Behavior:**
  - Define a constant `DEV_DEFAULT_JWT_SECRET = "devrecall-local-dev-secret-change-in-production"`.
  - Add a Pydantic `@model_validator(mode="after")` (or explicit `validate_production_security_settings(settings)`) triggered when `self.environment.strip().lower() == "production"`:
    - Reject `jwt_secret_key` if empty, equal to `DEV_DEFAULT_JWT_SECRET`, contains `"change-in-production"` / `"replace-with"`, or `len(jwt_secret_key.strip()) < 32`.
    - Reject `cors_origins` if empty, contains `"*"`, or any origin does not start with `https://` (`urlparse` scheme `== "https"`).
    - Require `https://` for `frontend_base_url` and (when `github_enabled=True`) `github_oauth_redirect_uri` and `github_frontend_return_url`.
    - Ensure `demo_mode` is `False` when `environment == "production"`.
  - Keep development/test (`ENVIRONMENT=development` or `demo` or pytest) behavior unchanged so existing test fixtures continue working cleanly.
- **Tests Needed:** Unit tests verifying `Settings(environment="production", ...)` rejects default JWT key, `< 32`-char JWT key, `http://` CORS origin, `*` wildcard CORS, `http://` OAuth redirect/return URLs, `demo_mode=True`, and accepts valid production HTTPS + `>= 32`-char secret configurations.
- **Potential Regressions:** None in local dev/pytest (`environment="development"`); prevents misconfigured production boots immediately on Render startup.

### Item 8: Expose Document Upload Limit Configuration via API
- **Exact Files:** [backend/app/schemas/health.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/schemas/health.py), [backend/app/api/routes/system.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/api/routes/system.py), [frontend/src/types/api.ts](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/types/api.ts), [frontend/src/utils/documentUpload.ts](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/utils/documentUpload.ts), [frontend/src/components/ingestion/UploadDocumentModal.tsx](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/components/ingestion/UploadDocumentModal.tsx), [frontend/src/pages/KnowledgeInboxPage.tsx](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/pages/KnowledgeInboxPage.tsx) (or `App.tsx` passing `backend.overview?.document_upload_max_bytes` / fetching `fetchSystemOverview` fallback).
- **Current Behavior:** Backend enforces `settings.document_upload_max_bytes` (default `10485760`), while `UploadDocumentModal` hardcodes `DEFAULT_DOCUMENT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024`. `/api/system/overview` returns `service`, `version`, `phase`, `database_dialect`, `counts`, `timestamp`.
- **Proposed Behavior:**
  - Add non-secret `document_upload_max_bytes: int` (and optionally `document_pdf_max_pages: int`) to `SystemOverviewResponse` in `schemas/health.py` and `routes/system.py` (with default fallback in TypeScript `SystemOverviewResponse`).
  - Pass or fetch `document_upload_max_bytes` into `KnowledgeInboxPage` → `UploadDocumentModal` (falling back safely to `DEFAULT_DOCUMENT_UPLOAD_MAX_BYTES` if `overview` hasn't loaded or is unavailable) so client-side validation & the `"Max size: ..."` label dynamically match backend `.env` settings.
- **Tests Needed:**
  - Update/extend `test_health.py` / `test_document_upload.py` to assert `GET /api/system/overview` returns `document_upload_max_bytes` reflecting configured `Settings`.
  - Add a Vitest assertion in `documentUpload.test.tsx` verifying `UploadDocumentModal` displays and enforces a custom backend-provided `document_upload_max_bytes` (e.g., `2 MB`).
- **Potential Regressions:** Check `test_health.py::test_system_overview_endpoint` to verify adding `document_upload_max_bytes` does not break strict dict equality assertions (`counts` is asserted specifically; top-level `phase`, `database_dialect`, `counts` are checked individually).

### Item 9: Dashboard Display of Hindsight Memory Synchronization Metrics
- **Exact Files:** [frontend/src/pages/DashboardPage.tsx](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/pages/DashboardPage.tsx), [frontend/src/components/dashboard/CompactSystemHealth.tsx](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/components/dashboard/CompactSystemHealth.tsx)
- **Current Behavior:** `GET /api/dashboard` returns `memory_sync` (`synced_count`, `pending_count`, `failed_count`, `pending_cleanup_count`, `last_synced_at`), and `DashboardPage.tsx` fetches `stats`, but neither `CompactSystemHealth` nor any other Dashboard component displays `stats.memory_sync`.
- **Proposed Behavior:**
  - Pass `memorySync={stats?.memory_sync ?? null}` into `CompactSystemHealth`.
  - In `CompactSystemHealth`, enhance the Hindsight service card subtitle and/or render a compact **Outbox Sync Strip** showing exact `synced_count`, `pending_count`, `failed_count`, `pending_cleanup_count`, and `last_synced_at` when available (with a direct link to `/memories` whenever `pending_count > 0 || failed_count > 0`, and honest `"Unavailable"` if `stats` failed).
- **Tests Needed:** Update or add frontend Vitest test (e.g., `tests/dashboardSync.test.tsx` or within existing dashboard/inbox tests) verifying `synced`, `pending`, `failed`, and `pending_cleanup_count` render accurately from `fetchDashboardStats` without inventing metrics when unavailable.
- **Potential Regressions:** Keep layout compact inside `CompactSystemHealth` so above-the-fold Dashboard height remains clean on desktop/mobile.

### Item 10: Python 3.12 Compatibility Verification and `.python-version`
- **Exact Files:** New `backend/.python-version` (and/or root `.python-version`), [backend/pyproject.toml](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/pyproject.toml)
- **Current Behavior:** No `.python-version` file exists; local venv runs Python `3.15.3`. `pyproject.toml` lists `requires-python = ">=3.11"` but omits `python-multipart` and `pypdf` that exist in `requirements.txt`. Code scan of `app/` and `tests/` found no Python `3.13+`-exclusive syntax.
- **Proposed Behavior:**
  - Add `.python-version` containing `3.12` (or exact `3.12.x` patch supported by Render) and set `PYTHON_VERSION` in `render.yaml`.
  - Sync `python-multipart>=0.0.20` and `pypdf>=5.0.0,<8.0.0` into `backend/pyproject.toml`.
  - Verify `pip install -r requirements.txt` and `pytest -v` inside an isolated Python 3.12 environment (if Python 3.12 is installed locally/in Docker, or explicitly mark for 2M.3 Render staging build verification if 3.12 binary is absent locally).
- **Tests Needed:** Run full `pytest -v` under Python 3.12.
- **Potential Regressions:** `cryptography 51.x` / `pypdf 7.x` / `hindsight-client 1.3.2` / `pydantic 2.14.x` support Python 3.12 cleanly; verifying live wheel installation in 3.12 confirms zero C-extension build issues on Render.

### Item 11: Render Blueprint Configuration (`render.yaml`)
- **Exact Files:** New `render.yaml` at repo root (`C:\Users\kolam\.gemini\antigravity\scratch\devrecall\render.yaml`).
- **Current Behavior:** No `render.yaml` exists.
- **Proposed Behavior:**
  - Define two `web` services in `render.yaml`:
    1. **`devrecall-api`** (`type: web`, `runtime: python`, `plan: starter`, `rootDir: backend`, `buildCommand: pip install --upgrade pip && pip install -r requirements.txt`, `startCommand: uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1`, `healthCheckPath: /api/health`, `disk: { name: devrecall-sqlite-data, mountPath: /var/data, sizeGB: 1 }`).
       - Pre-configured non-secret env vars: `ENVIRONMENT=production`, `API_PREFIX=/api`, `DATABASE_URL=sqlite:////var/data/devrecall.db`, `DEMO_MODE=false`, `HINDSIGHT_ENABLED=true`, `HINDSIGHT_BASE_URL=https://api.hindsight.vectorize.io`, `HINDSIGHT_SYNC_WORKER_ENABLED=true`, `LLM_ENABLED=true`, `LLM_PROVIDER=groq`, `LLM_BASE_URL=https://api.groq.com/openai/v1`, `GITHUB_ENABLED=true`, `EMAIL_ENABLED=false`, `PYTHON_VERSION=3.12.8` (or confirmed Render 3.12 version).
       - Generated secret: `JWT_SECRET_KEY` (`generateValue: true`).
       - Prompted secrets/URLs (`sync: false`, never committed): `HINDSIGHT_API_KEY`, `LLM_API_KEY`, `LLM_MODEL`, `CORS_ORIGINS`, `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_TOKEN_ENCRYPTION_KEY`, `GITHUB_OAUTH_REDIRECT_URI`, `GITHUB_FRONTEND_RETURN_URL`, `FRONTEND_BASE_URL`.
    2. **`devrecall-web`** (`type: web`, `runtime: static`, `rootDir: frontend`, `buildCommand: npm ci && npm run build`, `staticPublishPath: dist`, SPA rewrite `source: /*` -> `destination: /index.html`, `sync: false` for `VITE_API_BASE_URL` or `fromService` host URL mapping).
- **Tests Needed:** Validate `render.yaml` YAML syntax cleanly and check service root directories, build/start commands, and env key names against [config.py](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/backend/app/core/config.py) & [api.ts](file:///C:/Users/kolam/.gemini/antigravity/scratch/devrecall/frontend/src/services/api.ts).
- **Potential Regressions:** Note `VITE_API_BASE_URL` needs the full `https://` scheme (Render's `fromService: property: host` omits `https://`, whereas `sync: false` or `property: url` if supported — verify Render Blueprint spec before finalizing `VITE_API_BASE_URL` vs `sync: false`).

---

## 6. Test Plan for 2M.1

1. **New Backend Unit & Integration Tests (`tmp_path` + mocked clients):**
   - `PRAGMA journal_mode=WAL`, `PRAGMA busy_timeout=5000`, `PRAGMA synchronous=NORMAL`, `PRAGMA foreign_keys=ON`, automatic parent directory creation, and `:memory:` fallback.
   - `ENVIRONMENT=production` rejection of default/short `JWT_SECRET_KEY`, non-HTTPS `CORS_ORIGINS`/`GITHUB_*`/`FRONTEND_BASE_URL`, wildcard `*` CORS, and `DEMO_MODE=true`.
   - `GET /api/system/overview` returning configured `document_upload_max_bytes`.
2. **New Frontend Vitest Tests (mocked API):**
   - `UploadDocumentModal` inheriting `document_upload_max_bytes` dynamically.
   - `CompactSystemHealth` / `DashboardPage` rendering `stats.memory_sync` counts accurately.
3. **Full Regression & Compatibility Verification:**
   - Python 3.12 compatibility test (check whether Python 3.12 is installed locally; otherwise verify on Render/CI).
   - Full `pytest -v` (`>= 82` + new hardening tests, `0` failures).
   - Full `npm.cmd test`, `.\node_modules\.bin\tsc.cmd --noEmit`, `npm.cmd run build`.

---

## 7. Risks & Dependencies

- **Python 3.12 Local Binary Availability:** Local environment has Python `3.15.3`; if Python `3.12` is not installed locally, `3.12` wheel/pytest execution depends on Render staging build (2M.3) or installing `3.12` via `uv python install 3.12` (when authorized).
- **Render Blueprint URL Cross-Wiring (`CORS_ORIGINS`, `VITE_API_BASE_URL`, `GITHUB_*_URL`):** Default `*.onrender.com` hostnames are finalized upon Blueprint creation in 2M.2; if not wired via Blueprint expressions, those URL env vars must be populated right after initial Render URLs are assigned, followed by a frontend rebuild for `VITE_API_BASE_URL`.
- **`.gitignore` Defense-in-Depth:** Adding `*.pem` and `*.key` to `.gitignore` is recommended during 2M.1 to guard against accidental PEM placement.

---

## 8. Exact Recommended Implementation Order

1. **Confirm Category E decisions** (planning docs location, `pyproject.toml` sync, `*.pem`/`*.key` `.gitignore`, `README.md` update timing).
2. **Checkpoint Phase 6** (commit clean Phase 6 source, tests, `.env.example`, `.env.demo.example`, `.gitignore` to `main`, verifying zero `.env`/DBs/secrets staged).
3. **Implement Runtime Hardening** (SQLite WAL/pragmas in `session.py`, production secret/HTTPS validators in `config.py`, `document_upload_max_bytes` API + UI sync, Dashboard `memory_sync` UI display, `.python-version`, `pyproject.toml` sync, `render.yaml`).
4. **Verify & Test** (Python 3.12 compatibility check, backend `pytest -v`, frontend Vitest + `tsc` + Vite build, `render.yaml` validation).
5. **Commit 2M.1 Hardening Checkpoint** on `main` ready for 2M.2 Render provisioning.

---

## 9. Items Requiring User Approval

Please confirm before starting 2M.1 code edits and Git commits:
1. **Should `DEVRECALL_2M0_DEPLOYMENT_ARCHITECTURE.md` and `DEVRECALL_2M1_REPOSITORY_REVIEW.md` be committed to the repository** (e.g., at root or moved to `docs/`), or kept untracked/excluded from the Phase 6 commit?
2. **Checkpoint commit strategy:** One clean Phase 6 checkpoint commit (`Complete Phase 6 - UX, Sync Reliability, Demo Mode & Knowledge Ingestion`) followed by a second commit for 2M.1 Runtime Hardening + `render.yaml`?
3. **Approve adding `*.pem` and `*.key` to `.gitignore`**, syncing `python-multipart`/`pypdf` in `backend/pyproject.toml`, and keeping `@rollup/wasm-node` in `frontend/package.json`?
4. **Approve implementing the 2M.1 Runtime Hardening Plan (Items 1–11)** above?
