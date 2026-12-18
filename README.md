# DEVRECALL

> *"Your team's experience. Every developer's advantage."*

DEVRECALL is a persistent engineering memory platform designed to help software teams remember previous implementations, bugs, technical decisions, limitations, and verified solutions.

This repository contains **Phase 5: GitHub Integration & Repository Intelligence** — building on Phases 1–4 with read-only GitHub App OAuth & repository linking, an interactive Repository Explorer, SQLite FTS5 language-aware code indexing & search, Dual Retrieval (Hindsight memories + indexed source code with explicit private-code LLM disclosure consent), and read-only Pull Request Intelligence.

---

## Technology Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, React Router, Lucide Icons
- **Backend:** Python, FastAPI, Uvicorn, Pydantic Settings, HTTPX
- **Database & Code Search:** SQLite, SQLAlchemy 2.0, SQLite FTS5 (`porter unicode61` full-text code chunk index)
- **GitHub Integration:** GitHub App OAuth + RS256 App JWT + Fernet-encrypted user OAuth tokens + ephemeral read-only installation tokens (`cryptography`)
- **Persistent Memory Engine:** Hindsight Cloud (`hindsight-client` async SDK)
- **LLM Integration:** Swappable OpenAI-compatible provider abstraction (supports OpenAI, Groq, and compatible `/chat/completions` gateways)
- **API Communication:** REST over HTTP/JSON with configurable CORS

---

## Phase 5 Architecture: GitHub Intelligence, Code Index, SQLite & Hindsight

DEVRECALL keeps **SQLite** as the authoritative source of truth while **Hindsight Cloud** stores persistent engineering memories and **SQLite FTS5** stores language-aware repository code chunks separately:

| Component | Responsibilities |
| --- | --- |
| **SQLite (Source of Truth)** | Stores users, revocable JWT sessions, projects, engineering experiences, `agent_runs`, encrypted `github_connections`, verified `github_installations`, `github_repository_links`, `indexed_repository_files`, `indexed_code_chunks`, and `code_chunks_fts` (FTS5). |
| **Hindsight Cloud (Semantic Memory)** | Maintains isolated per-user/project banks (`devrecall-u-{owner_id}-p-{project_id}`) with deterministic document IDs (`exp-{experience_id}`). Kept strictly separate from indexed repository code. |
| **GitHub App Integration (`GitHubService`)** | Generates RS256 App JWTs, validates single-use user-bound OAuth states, encrypts user OAuth tokens with Fernet, verifies installation ownership live, and mints ephemeral read-only installation tokens in memory (never stored in SQLite). |
| **Code Index (`CodeIndexService`)** | Incrementally indexes linked repositories via GitHub Git Tree + Blob APIs using blob SHA diffing, excludes secrets/binaries/lockfiles/dependencies, chunks Python (`ast`), TS/JS, and Markdown into `code_chunks_fts`, and serves BM25 code search. |
| **Dual Retrieval & PR Intelligence** | Combines Hindsight engineering memories with SQLite FTS5 code chunks in `AgentService` and `PullRequestIntelligenceService`, gating private repository diffs and code excerpts behind explicit developer LLM disclosure consent. |

### REUSE / ADAPT / CREATE Workflow

1. **Problem Submission (`POST /api/agent/analyze`):** Developer submits an engineering problem, optional technical context, optional owned `project_id`, recall depth (`low` | `mid` | `high`), and relevant technology tags.
2. **Scoped Recall & SQLite Hydration:** `AgentService` queries only the authenticated user's authorized Hindsight project banks and hydrates candidate results strictly from owned SQLite rows (`Project.owner_id == current_user.id`). Cross-user or nonexistent IDs are dropped before reaching the LLM.
3. **Structured Comparison & Safety Grounding:** Both `<developer_problem>` and `<retrieved_memory>` blocks are escaped and treated strictly as untrusted data. Backend validation verifies that every evidence citation references an actually retrieved, owned SQLite experience ID and forces `REUSE`/`ADAPT`/`CREATE` consistency:
   - **`REUSE`**: A verified or directly matching retrieved experience can be applied with minimal changes.
   - **`ADAPT`**: Retrieved experiences are partially applicable or carry documented caveats requiring adaptation.
   - **`CREATE`**: No relevant prior memories fit (or retrieved approaches were deprecated/unsuitable). When zero memories are retrieved or Hindsight is disabled/unreachable, backend guardrails enforce `recommended_action="CREATE"`, `evidence=[]`, and `confidence="none"` with zero fabricated references.
4. **Structured Output:** Returns `problem_understanding` (`summary`, `core_goal`, `key_constraints`, `search_query_used`), `recalled_experiences`, grounded `evidence`, `recommended_action`, `recommendation`, `reasoning`, `risks_and_limitations`, and `confidence`. Read-only advisory behavior: DEVRECALL never modifies source files, creates commits, or runs deployments automatically.

### Developer Outcome Learning Cycle

1. After reviewing or applying a recommendation, the developer confirms the outcome via **`POST /api/agent/runs/{run_id}/outcome`**:
   - **`accepted`** — Recommendation adopted (kept `unverified` until tested).
   - **`modified`** — Recommendation adapted during implementation (kept `unverified`).
   - **`rejected`** — Alternative approach chosen instead.
   - **`successfully_tested`** — Verified working through testing; the **only** outcome status that marks a newly created or updated memory as **`verified`**.
2. Outcome status and optional notes are persisted on the `AgentRun` in SQLite.
3. If `save_to_memory=true` (creating a new experience in an owned project or updating an existing/recalled `target_experience_id`), DEVRECALL saves the record in SQLite first (`source_type="agent_outcome"`) and immediately synchronizes it to Hindsight via `HindsightService` (`ensure_project_bank` + `retain_experience`) so future sessions can recall what worked and what failed.

*Note: Multi-member team workspaces and organization RBAC remain deferred to Phase 6+. Enabling live Pull Request Intelligence on private repositories requires granting `Pull requests: Read-only` in your GitHub App settings and refreshing installation permissions.*

---

## Folder Structure

```text
devrecall/
├── README.md
├── .gitignore
├── backend/
│   ├── .env.example
│   ├── pyproject.toml
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py                        # FastAPI entry point, CORS & lifespan service cleanup
│   │   ├── api/
│   │   │   ├── deps.py                    # Dependency providers (HindsightService, LLMProvider, AgentService)
│   │   │   ├── router.py                  # Central API router (/api)
│   │   │   ├── serializers.py             # Ownership helpers and ORM-to-schema serializers
│   │   │   └── routes/
│   │   │       ├── agent.py               # /api/agent/* status, analyze, runs, outcome endpoints
│   │   │       ├── auth.py                # Register, login, logout, current user
│   │   │       ├── dashboard.py           # User-scoped dashboard statistics
│   │   │       ├── experiences.py         # Experience CRUD + single/batch Hindsight sync
│   │   │       ├── health.py              # GET /api/health (SQLite + Hindsight status)
│   │   │       ├── projects.py            # Project CRUD + bank provisioning/sync
│   │   │       ├── search.py              # Keyword search & Hindsight semantic recall
│   │   │       └── system.py              # GET /api/system/overview
│   │   ├── core/
│   │   │   ├── config.py                  # Environment-driven Settings (incl. HINDSIGHT_* & LLM_*)
│   │   │   ├── exceptions.py              # Structured JSON error handlers
│   │   │   └── security.py                # Password hashing, JWT tokens, session checks
│   │   ├── db/
│   │   │   ├── base.py                    # SQLAlchemy DeclarativeBase & TimestampMixin
│   │   │   ├── migrations.py              # Safe additive SQLite schema migrations
│   │   │   └── session.py                 # SQLite engine, SessionLocal, init_db, health check
│   │   ├── models/
│   │   │   ├── agent_run.py               # agent_runs table (analysis & developer outcomes)
│   │   │   ├── auth_session.py            # auth_sessions table
│   │   │   ├── experience.py              # engineering_experiences table (+ sync metadata)
│   │   │   ├── project.py                 # projects table (+ hindsight_bank_id)
│   │   │   └── user.py                    # users table
│   │   ├── schemas/
│   │   │   ├── agent.py                   # Agent request/response & outcome Pydantic schemas
│   │   │   ├── auth.py
│   │   │   ├── dashboard.py
│   │   │   ├── experience.py
│   │   │   ├── health.py
│   │   │   └── project.py
│   │   └── services/
│   │       ├── agent.py                   # AgentService orchestration, grounding & outcome learning
│   │       ├── hindsight.py               # Async Hindsight Cloud client & isolation helpers
│   │       └── llm.py                     # Swappable LLMProvider protocol & OpenAICompatibleLLMProvider
│   └── tests/
│       ├── conftest.py                    # Isolated temp DB & mocked Hindsight/LLM fixtures
│       ├── test_agent_llm.py              # LLM provider, error redaction & evidence grounding tests
│       ├── test_agent_routes.py           # /api/agent/* auth, isolation, recall & outcome route tests
│       ├── test_health.py                 # Health, overview, CORS, and error handler tests
│       ├── test_hindsight_routes.py       # Hindsight route integration, isolation & outage tests
│       ├── test_hindsight_service.py      # HindsightService unit & redaction tests
│       └── test_phase2.py                 # Auth, projects, experiences, search & dashboard tests
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx                        # Protected/public routes & shared backend health hook
        ├── main.tsx
        ├── index.css
        ├── vite-env.d.ts
        ├── components/
        │   ├── agent/
        │   │   ├── AgentAnalysisView.tsx  # Structured recommendation, evidence & verification view
        │   │   └── AgentOutcomePanel.tsx  # Outcome confirmation & memory learning controls
        │   ├── auth/ProtectedRoute.tsx
        │   ├── experiences/
        │   │   ├── ExperienceDetailModal.tsx
        │   │   └── ExperienceFormModal.tsx
        │   ├── layout/
        │   │   ├── AppLayout.tsx
        │   │   └── Sidebar.tsx
        │   ├── projects/ProjectFormModal.tsx
        │   └── ui/
        │       ├── ConfirmDialog.tsx
        │       ├── ExperienceBadges.tsx
        │       ├── PageHeader.tsx
        │       ├── PlaceholderPanel.tsx
        │       ├── StatusBadge.tsx
        │       └── TagInput.tsx
        ├── contexts/
        │   ├── AuthContext.tsx
        │   └── ToastContext.tsx
        ├── hooks/
        │   └── useBackendHealth.ts        # Polls /api/health and /api/system/overview
        ├── pages/
        │   ├── AgentPage.tsx              # AI Engineering Agent problem workspace & run history
        │   ├── DashboardPage.tsx          # Stats, recent items, backend & Hindsight health
        │   ├── LoginPage.tsx
        │   ├── MemoriesPage.tsx           # Experience CRUD, sync badges, retry & batch retry
        │   ├── ProjectDetailPage.tsx      # Project-scoped experiences & Hindsight sync actions
        │   ├── ProjectsPage.tsx
        │   ├── RegisterPage.tsx
        │   ├── SearchPage.tsx             # Keyword Search and Hindsight Semantic Recall modes
        │   └── SettingsPage.tsx           # Account info & live backend, Hindsight, and LLM status
        ├── services/
        │   └── api.ts                     # Typed REST client using VITE_API_BASE_URL
        └── types/
            └── api.ts                     # Shared TypeScript API contracts
```

---

## Installation & Configuration

### Prerequisites

- **Python** 3.11+ (tested with Python 3.15 / `uv`)
- **Node.js** 20+ (LTS) and **npm**
- A **Hindsight Cloud** API key (optional — when `HINDSIGHT_ENABLED=false`, DEVRECALL runs in SQLite-only mode)
- An OpenAI-compatible or **Groq** API key for live AI Engineering Agent analysis (optional — when unconfigured, `/api/agent/analyze` returns explicit `503 llm_not_configured` without fabricating AI output)

### 1. Backend Setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

*(Alternatively, with `uv`: `uv venv .venv` and `uv pip install --python .venv\Scripts\python.exe -r requirements.txt`.)*

Configure `backend/.env` with your local credentials (never commit `.env` to Git):

- Generate a strong random `JWT_SECRET_KEY`.
- **Hindsight Cloud (optional):**
  - `HINDSIGHT_ENABLED=true`
  - `HINDSIGHT_BASE_URL=https://api.hindsight.vectorize.io`
  - `HINDSIGHT_API_KEY=<your-hindsight-api-key>`
- **Groq LLM Provider (example for DEVRECALL AI Agent):**
  ```ini
  LLM_ENABLED=true
  LLM_PROVIDER=groq
  LLM_BASE_URL=https://api.groq.com/openai/v1
  LLM_API_KEY=<your-groq-api-key>
  LLM_MODEL=openai/gpt-oss-120b
  LLM_TIMEOUT_SECONDS=30
  LLM_TEMPERATURE=0.2
  LLM_MAX_TOKENS=1600
  ```
  *(When using OpenAI or another OpenAI-compatible gateway instead of Groq, set `LLM_PROVIDER=openai_compatible` and point `LLM_BASE_URL` and `LLM_MODEL` accordingly. Note: reasoning models such as `openai/gpt-oss-120b` share `LLM_MAX_TOKENS` between internal reasoning and JSON output; increase `LLM_MAX_TOKENS` if complex multi-memory analyses truncate.)*

### 2. Frontend Setup

```powershell
cd frontend
npm install
Copy-Item .env.example .env
```

*(If PowerShell blocks `npm.ps1` due to execution policy, use `npm.cmd`.)*

---

## Running the Application

### Start the Backend (FastAPI)

From the `backend/` directory:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

- API root: `http://127.0.0.1:8000/`
- Health check: `http://127.0.0.1:8000/api/health`
- Interactive OpenAPI docs: `http://127.0.0.1:8000/docs`

### Start the Frontend (Vite)

From the `frontend/` directory:

```powershell
npm run dev
```

*(Or `npm.cmd run dev` on Windows PowerShell with restricted script policy.)*

- Web UI: `http://localhost:5173`

---

## Configuration & API Endpoints

### Environment Variables

All JWT signing secrets, Hindsight API keys, and LLM credentials stay strictly on the backend and are never exposed to the frontend.

- **Backend (`backend/.env`):**
  - Core: `APP_NAME`, `APP_VERSION`, `ENVIRONMENT`, `API_PREFIX` (`/api`), `HOST` (`127.0.0.1`), `PORT` (`8000`)
  - Database & CORS: `DATABASE_URL` (`sqlite:///./devrecall.db`), `CORS_ORIGINS` (`http://localhost:5173,http://127.0.0.1:5173`)
  - Auth: `JWT_SECRET_KEY`, `JWT_ALGORITHM` (`HS256`), `ACCESS_TOKEN_EXPIRE_MINUTES` (`1440`)
  - Hindsight: `HINDSIGHT_ENABLED` (`false` in `.env.example`), `HINDSIGHT_BASE_URL` (`https://api.hindsight.vectorize.io`), `HINDSIGHT_API_KEY`, `HINDSIGHT_RECALL_BUDGET` (`low` | `mid` | `high`), `HINDSIGHT_TIMEOUT_SECONDS` (`10`)
  - LLM Agent:
    - `LLM_ENABLED` (`false` by default in `.env.example`; set `true` to enable live agent analysis)
    - `LLM_PROVIDER` (`openai_compatible` or `groq`)
    - `LLM_BASE_URL` (`https://api.openai.com/v1`, or `https://api.groq.com/openai/v1` for Groq)
    - `LLM_API_KEY` (required when `LLM_ENABLED=true`; keep secret)
    - `LLM_MODEL` (e.g. `gpt-4o-mini` for OpenAI, `openai/gpt-oss-120b` for Groq)
    - `LLM_TIMEOUT_SECONDS` (float, default `30`, valid `(0, 300]`)
    - `LLM_TEMPERATURE` (float, default `0.2`, valid `[0.0, 1.5]`)
    - `LLM_MAX_TOKENS` (int, default `1600`, valid `[128, 16384]`)
  - GitHub App (Phase 5):
    - `GITHUB_ENABLED` (`false` in `.env.example`; set `true` to enable GitHub integration)
    - `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
    - `GITHUB_APP_PRIVATE_KEY` or `GITHUB_APP_PRIVATE_KEY_PATH` (RS256 PEM private key kept outside Git)
    - `GITHUB_TOKEN_ENCRYPTION_KEY` (Fernet base64 key for encrypting stored OAuth tokens)
    - `GITHUB_OAUTH_REDIRECT_URI` (e.g. `http://127.0.0.1:8000/api/github/callback`)
    - `GITHUB_FRONTEND_RETURN_URL` (`http://localhost:5173/settings`)
- **Frontend (`frontend/.env`):**
  - `VITE_API_BASE_URL` (`http://127.0.0.1:8000`)

### Implemented API Endpoints

- **System & Health**
  - `GET /` — Service metadata and documentation links
  - `GET /api/health` — Backend, SQLite database, and Hindsight connection status (`connected`, `disabled`, `degraded`, or `unreachable`, plus `hindsight_version`)
  - `GET /api/system/overview` — SQLite dialect and system table counts
- **Authentication & Dashboard**
  - `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` — Authentication & session management
  - `GET /api/dashboard` — Live user-scoped project and experience statistics
- **Projects & Memory Banks**
  - `GET/POST /api/projects`, `GET/PATCH/DELETE /api/projects/{project_id}` — User-scoped project CRUD with Hindsight bank assignment/cleanup
  - `POST /api/projects/{project_id}/sync-bank` — Idempotently provision or retry creating a project's Hindsight memory bank
- **Engineering Experiences & Synchronization**
  - `GET/POST /api/experiences`, `GET/PATCH/DELETE /api/experiences/{experience_id}` — User-scoped experience CRUD with SQLite-first persistence and deterministic Hindsight document upsert/delete
  - `POST /api/experiences/{experience_id}/sync` — Retry Hindsight synchronization for a single experience
  - `POST /api/experiences/sync-pending` — Batch retry Hindsight synchronization for `pending` or `failed` experiences (optional `?project_id=...`)
- **Search & Semantic Recall**
  - `GET /api/search` — Authenticated SQLite keyword search across titles, descriptions, context, implementation details, technologies, and types
  - `GET /api/search/recall` — Hindsight semantic recall hydrated strictly from owned SQLite rows
- **AI Engineering Agent (`/api/agent`)**
  - `GET /api/agent/status` — Authenticated non-secret LLM provider (`ready`, `unconfigured`, `disabled`, missing env variable hints) and Hindsight readiness status
  - `POST /api/agent/analyze` — Dual-retrieval problem analysis (Hindsight memories + optional SQLite FTS5 code context with explicit private-repo disclosure consent), grounded `REUSE` / `ADAPT` / `CREATE` output, and persistent `AgentRun`
  - `GET /api/agent/runs` — Paginated list of previous agent runs owned by the authenticated user (supports `project_id`, `outcome_status`, `page`, `page_size`)
  - `GET /api/agent/runs/{run_id}` — Fetch a single owned agent run hydrated with recalled and outcome experiences
  - `POST /api/agent/runs/{run_id}/outcome` — Record developer-confirmed outcome (`accepted`, `modified`, `rejected`, `successfully_tested`), optional notes, and preserve/update an engineering memory in SQLite + Hindsight
- **GitHub App, Explorer, Code Index & PR Intelligence (Phase 5)**
  - `GET /api/github/status`, `GET /api/github/connect-url`, `GET /api/github/callback`, `DELETE /api/github/connection` — Read-only GitHub App OAuth, encrypted token lifecycle, and clean disconnect
  - `GET /api/github/installations`, `GET /api/github/repositories` — Verified installation discovery & paginated repository picker search
  - `GET/POST/DELETE /api/projects/{project_id}/github/link` — One-to-one project-to-repository linking & safe unlinking
  - `GET /api/projects/{project_id}/github/branches`, `GET /api/projects/{project_id}/github/tree`, `GET /api/projects/{project_id}/github/file` — Read-only Repository Explorer with binary/large-file/path-traversal/rate-limit safeguards
  - `GET /api/projects/{project_id}/code-index/status`, `POST /api/projects/{project_id}/code-index/sync`, `GET /api/projects/{project_id}/code-index/files`, `GET /api/code-search` — Incremental GitHub indexing & SQLite FTS5 code search
  - `GET /api/projects/{project_id}/github/pulls`, `GET /api/projects/{project_id}/github/pulls/{pr_number}`, `POST /api/projects/{project_id}/github/pulls/{pr_number}/analyze` — Read-only PR listing, file diff inspection (redacting secrets), and Dual Retrieval PR risk/lesson analysis

---

## Testing & Verification

### Backend Tests (`pytest`)

From `backend/` (uses temporary isolated SQLite databases and mocked Hindsight/LLM clients; never alters `backend/devrecall.db`):

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

### Frontend TypeScript Check & Production Build

From `frontend/`:

```powershell
.\node_modules\.bin\tsc.cmd --noEmit
npm.cmd run build
```

## PR Intelligence Verification

This documentation change verifies DEVRECALL's
read-only Pull Request Intelligence workflow.
