# DEVRECALL

> *"Your team's experience. Every developer's advantage."*

DEVRECALL is a persistent engineering memory platform designed to help software teams remember previous implementations, bugs, technical decisions, limitations, and verified solutions.

This repository contains **Phase 3: Hindsight Memory Integration** — building on Phase 2 authentication, project management, and engineering experience CRUD with persistent Hindsight Cloud semantic memory banks, per-experience sync tracking and retries, and SQLite-hydrated semantic recall.

---

## Technology Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, React Router, Lucide Icons
- **Backend:** Python, FastAPI, Uvicorn, Pydantic Settings
- **Database:** SQLite, SQLAlchemy 2.0
- **Persistent Memory Engine:** Hindsight Cloud (`hindsight-client` async SDK)
- **API Communication:** REST over HTTP/JSON with configurable CORS

---

## Architecture: SQLite vs. Hindsight Responsibilities

DEVRECALL keeps **SQLite** as the primary source of truth while **Hindsight Cloud** provides semantic indexing and recall:

| Responsibility | SQLite (Source of Truth) | Hindsight Cloud (Semantic Memory) |
| --- | --- | --- |
| **Users & Sessions** | Stores accounts, PBKDF2 password hashes, and revocable JWT sessions | Not stored in Hindsight |
| **Projects & Experiences** | Authoritative storage for projects, engineering experiences, and ownership | Stores formatted experience documents (`exp-{experience_id}`) for semantic search |
| **Isolation & Authorization** | Enforces strict `owner_id` authorization on every API request | One isolated memory bank per user/project (`devrecall-u-{owner_id}-p-{project_id}`) plus strict owner/project/category/tech tags |
| **Sync State & Outage Resilience** | Tracks `hindsight_sync_status` (`pending`, `synced`, `failed`), `hindsight_sync_error`, and `hindsight_synced_at` | Outages never block SQLite writes or cause `/api/health` to fail; failed syncs can be retried individually or in batch |
| **Search & Recall** | Exact SQLite keyword search (`GET /api/search`) and dashboard aggregations | Semantic recall (`GET /api/search/recall`) returns matching experience IDs and relevance scores, hydrated strictly from owned SQLite rows |

*Note: LLM synthesis and GitHub repository indexing remain intentionally excluded and deferred to later phases.*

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
│   │   ├── main.py                        # FastAPI entry point, CORS, lifespan DB & Hindsight cleanup
│   │   ├── api/
│   │   │   ├── deps.py                    # FastAPI dependency providers (HindsightService)
│   │   │   ├── router.py                  # Central API router (/api)
│   │   │   ├── serializers.py             # Ownership helpers and ORM-to-schema serializers
│   │   │   └── routes/
│   │   │       ├── auth.py                # Register, login, logout, current user
│   │   │       ├── dashboard.py           # User-scoped dashboard statistics
│   │   │       ├── experiences.py         # Experience CRUD + single/batch Hindsight sync
│   │   │       ├── health.py              # GET /api/health (SQLite + Hindsight status)
│   │   │       ├── projects.py            # Project CRUD + bank provisioning/sync
│   │   │       ├── search.py              # Keyword search & Hindsight semantic recall
│   │   │       └── system.py              # GET /api/system/overview
│   │   ├── core/
│   │   │   ├── config.py                  # Environment-driven Settings (incl. HINDSIGHT_*)
│   │   │   ├── exceptions.py              # Structured JSON error handlers
│   │   │   └── security.py                # Password hashing, JWT tokens, session checks
│   │   ├── db/
│   │   │   ├── base.py                    # SQLAlchemy DeclarativeBase & TimestampMixin
│   │   │   ├── migrations.py              # Safe additive SQLite schema migrations
│   │   │   └── session.py                 # SQLite engine, SessionLocal, init_db, health check
│   │   ├── models/
│   │   │   ├── auth_session.py            # auth_sessions table
│   │   │   ├── experience.py              # engineering_experiences table (+ sync metadata)
│   │   │   ├── project.py                 # projects table (+ hindsight_bank_id)
│   │   │   └── user.py                    # users table
│   │   ├── schemas/
│   │   │   ├── auth.py
│   │   │   ├── dashboard.py
│   │   │   ├── experience.py
│   │   │   ├── health.py
│   │   │   └── project.py
│   │   └── services/
│   │       └── hindsight.py               # Async Hindsight Cloud client & isolation helpers
│   └── tests/
│       ├── conftest.py                    # Isolated temp DB & mocked Hindsight fixtures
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
        │   ├── DashboardPage.tsx          # Stats, recent items, backend & Hindsight health
        │   ├── LoginPage.tsx
        │   ├── MemoriesPage.tsx           # Experience CRUD, sync badges, retry & batch retry
        │   ├── ProjectDetailPage.tsx      # Project-scoped experiences & Hindsight sync actions
        │   ├── ProjectsPage.tsx
        │   ├── RegisterPage.tsx
        │   ├── SearchPage.tsx             # Keyword Search and Hindsight Semantic Recall modes
        │   └── SettingsPage.tsx           # Account info & live backend/Hindsight runtime status
        ├── services/
        │   └── api.ts                     # Typed REST client using VITE_API_BASE_URL
        └── types/
            └── api.ts                     # Shared TypeScript API contracts
```

---

## Installation & Hindsight Cloud Configuration

### Prerequisites

- **Python** 3.11+ (tested with Python 3.15 / `uv`)
- **Node.js** 20+ (LTS) and **npm**
- A **Hindsight Cloud** API key (optional — when `HINDSIGHT_ENABLED=false`, DEVRECALL runs cleanly in SQLite-only mode)

### 1. Backend Setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

*(Alternatively, with `uv`: `uv venv .venv` and `uv pip install --python .venv\Scripts\python.exe -r requirements.txt`.)*

Update `backend/.env` with your local secrets (never commit `.env` to Git):

- Generate a strong random `JWT_SECRET_KEY`.
- To enable Hindsight Cloud:
  - Set `HINDSIGHT_ENABLED=true`
  - Set `HINDSIGHT_BASE_URL=https://api.hindsight.vectorize.io`
  - Set `HINDSIGHT_API_KEY=<your-hindsight-api-key>`
  - Optionally tune `HINDSIGHT_RECALL_BUDGET` (`low` | `mid` | `high`) and `HINDSIGHT_TIMEOUT_SECONDS` (default `10`).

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

All Hindsight credentials and JWT secrets remain strictly on the backend and are never sent to or stored in the frontend.

- **Backend (`backend/.env`):**
  - `APP_NAME`, `APP_VERSION`, `ENVIRONMENT`, `API_PREFIX` (`/api`)
  - `HOST` (`127.0.0.1`), `PORT` (`8000`)
  - `DATABASE_URL` (`sqlite:///./devrecall.db`)
  - `CORS_ORIGINS` (`http://localhost:5173,http://127.0.0.1:5173`)
  - `JWT_SECRET_KEY`, `JWT_ALGORITHM` (`HS256`), `ACCESS_TOKEN_EXPIRE_MINUTES` (`1440`)
  - `HINDSIGHT_ENABLED` (`false` by default in `.env.example`; set `true` for Hindsight Cloud)
  - `HINDSIGHT_BASE_URL` (`https://api.hindsight.vectorize.io`)
  - `HINDSIGHT_API_KEY` (required when `HINDSIGHT_ENABLED=true`; keep secret)
  - `HINDSIGHT_RECALL_BUDGET` (`low`, `mid`, or `high`; default `low`)
  - `HINDSIGHT_TIMEOUT_SECONDS` (float, default `10`)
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
  - `POST /api/experiences/sync-pending` — Batch retry Hindsight synchronization for `pending` or `failed` experiences (supports optional `?project_id=...`)
- **Search & Semantic Recall**
  - `GET /api/search` — Authenticated SQLite keyword search across titles, descriptions, context, implementation details, technologies, and types
  - `GET /api/search/recall` — Hindsight semantic recall (`q`, optional `experience_type`, `project_id`, `technology`, `budget`, `limit`), returning relevance scores and experiences hydrated strictly from owned SQLite rows

---

## Testing & Verification

### Backend Tests (`pytest`)

From `backend/` (uses temporary isolated SQLite databases and mocked Hindsight clients; never alters `backend/devrecall.db`):

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

### Frontend TypeScript Check & Production Build

From `frontend/`:

```powershell
.\node_modules\.bin\tsc.cmd --noEmit
npm.cmd run build
```
