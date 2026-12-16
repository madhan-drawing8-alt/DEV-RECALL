# DEVRECALL

> *"Your team's experience. Every developer's advantage."*

DEVRECALL is a persistent engineering memory platform designed to help software teams remember previous implementations, bugs, technical decisions, limitations, and verified solutions.

This repository contains **Phase 1: Foundation Setup** — establishing the project architecture, FastAPI REST API, SQLite + SQLAlchemy relational schema, and dark-mode developer UI shell connected to the backend health endpoint.

---

## Technology Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, React Router, Lucide Icons
- **Backend:** Python, FastAPI, Uvicorn, Pydantic Settings
- **Database:** SQLite, SQLAlchemy 2.0
- **API Communication:** REST over HTTP/JSON with configurable CORS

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
│   │   ├── main.py                  # FastAPI entry point, CORS, lifespan DB init
│   │   ├── api/
│   │   │   ├── router.py            # Central API router (/api)
│   │   │   └── routes/
│   │   │       ├── health.py        # GET /api/health
│   │   │       └── system.py        # GET /api/system/overview
│   │   ├── core/
│   │   │   ├── config.py            # Environment-driven Settings
│   │   │   └── exceptions.py        # Structured JSON error handlers
│   │   ├── db/
│   │   │   ├── base.py              # SQLAlchemy DeclarativeBase & TimestampMixin
│   │   │   └── session.py           # SQLite engine, SessionLocal, init_db, health check
│   │   ├── models/
│   │   │   ├── user.py              # users table
│   │   │   ├── project.py           # projects table
│   │   │   └── experience.py        # engineering_experiences table
│   │   └── schemas/
│   │       └── health.py            # Pydantic response schemas
│   └── tests/
│       └── test_health.py           # API, schema, CORS, and error handling tests
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx                  # Route definitions & shared backend health hook
        ├── main.tsx
        ├── index.css
        ├── vite-env.d.ts            # Vite client & VITE_API_BASE_URL types
        ├── components/
        │   ├── layout/
        │   │   ├── AppLayout.tsx    # Responsive shell with mobile topbar
        │   │   └── Sidebar.tsx      # Navigation, branding, and live API status pill
        │   └── ui/
        │       ├── PageHeader.tsx
        │       ├── PlaceholderPanel.tsx
        │       └── StatusBadge.tsx
        ├── hooks/
        │   └── useBackendHealth.ts  # Health and system overview polling/refresh state
        ├── pages/
        │   ├── DashboardPage.tsx    # Live backend & SQLite health + table counts
        │   ├── ProjectsPage.tsx     # Phase 1 placeholder
        │   ├── MemoriesPage.tsx     # Phase 1 placeholder + schema category overview
        │   ├── SearchPage.tsx       # Phase 1 placeholder
        │   └── SettingsPage.tsx     # Non-secret client runtime configuration
        ├── services/
        │   └── api.ts               # Typed REST client using VITE_API_BASE_URL
        └── types/
            └── api.ts               # Shared TypeScript API contracts
```

---

## Installation Instructions

### Prerequisites

- **Python** 3.11+ (tested with Python 3.15 / `uv`)
- **Node.js** 20+ (LTS) and **npm**

### 1. Backend Setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

*(Alternatively, with `uv`: `uv venv .venv` and `uv pip install --python .venv\Scripts\python.exe -r requirements.txt`.)*

### 2. Frontend Setup

```powershell
cd frontend
npm install
Copy-Item .env.example .env
```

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

*(If PowerShell blocks `npm.ps1` due to execution policy, use `npm.cmd run dev`.)*

- Web UI: `http://localhost:5173`

---

## Configuration & Endpoints

### Environment Variables

- **Backend (`backend/.env`)**:
  - `APP_NAME`, `APP_VERSION`, `ENVIRONMENT`, `API_PREFIX` (`/api`)
  - `HOST` (`127.0.0.1`), `PORT` (`8000`)
  - `DATABASE_URL` (`sqlite:///./devrecall.db`)
  - `CORS_ORIGINS` (`http://localhost:5173,http://127.0.0.1:5173`)
- **Frontend (`frontend/.env`)**:
  - `VITE_API_BASE_URL` (`http://127.0.0.1:8000`)

### Implemented API Endpoints

- `GET /` — Service metadata and documentation links
- `GET /api/health` — Backend and SQLite database connectivity check
- `GET /api/system/overview` — SQLite dialect and live row counts (`users`, `projects`, `engineering_experiences`)

---

## Running Backend Tests

From the `backend/` directory:

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```
