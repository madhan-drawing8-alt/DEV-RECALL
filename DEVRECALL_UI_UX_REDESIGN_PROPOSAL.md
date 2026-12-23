# DEVRECALL — Product UI/UX Simplification & Redesign Proposal

> **Status:** Design & Audit Only (Zero application source files, databases, environment variables, or deployment settings modified)  
> **Baseline Verified:** Branch `main` at commit `646a76d Allow Railway frontend preview domain`  
> **Product Identity:** *"Your team's experience. Every developer's advantage."*

---

## A. Current UX Audit

All observations below are derived directly from the current React 19 + TypeScript + Tailwind CSS v4 frontend source files.

### 1. Screen-by-Screen Observations

| Screen / Component | Source File | Current State | Primary UX Issue |
| :--- | :--- | :--- | :--- |
| **App Shell & Top Bar** | `frontend/src/components/layout/AppLayout.tsx` | Sticky top bar with mobile menu button, Universal Search button (`Ctrl K` / `⌘K`), optional `Demo Workspace` badge, mobile API status dot, and `AccountMenu`. | Clean and functional. Keep the `Ctrl/⌘K` search entry and `AccountMenu`. On desktop, API status is pushed to the bottom of the sidebar while the Dashboard header also repeats `"Platform Online"`. |
| **Sidebar** | `frontend/src/components/layout/Sidebar.tsx` | 3 groups (`Workspace`, `Intelligence`, `Preferences`), 10 nav items, `Recently Viewed` section (up to 5 items), user profile card with Logout button, and bottom API status card (`"API Connected"` / `"Read-Only Code"`). | **Overloaded & duplicated:** (1) User account + Sign Out appears in **both** the top-right `AccountMenu` **and** the bottom sidebar card. (2) Brand tagline sits inside the sidebar header, consuming vertical space. (3) `Search Memory & Code` duplicates the top bar Universal Search (`Ctrl/⌘K`). (4) `Repository Explorer` and `Pull Requests` are split across `?intent=explorer` and `?intent=pull-requests` query params on `/projects`. |
| **Dashboard (`/` )** | `frontend/src/pages/DashboardPage.tsx` | `PageHeader` with `"Platform Online"` badge + `Refresh Workspace` button, `MemoryLifecycleHero`, 5-card `MissionMetricsGrid`, 4-card `QuickActionsPanel`, 2-column `EngineeringActivityFeed` + `ConnectedWorkspacePanel`, and full `CompactSystemHealth` panel with expandable diagnostics. | **Severe competition for attention:** Fires 7 parallel API calls on load just to render a mix of marketing explanation (`Remember → Recall → Learn → Reuse`), KPI cards, quick actions, activity feed, GitHub status, and backend diagnostics. Feels like a demo/monitoring console rather than a developer's daily workspace. |
| **Settings (`/settings`)** | `frontend/src/pages/SettingsPage.tsx` | Combines account summary card (with Sign Out), `ChangePasswordCard`, `GitHubConnectionCard`, and `Client Runtime Configuration` (backend URL, Hindsight, Groq, GitHub status). | **Mixed responsibilities:** Operational integration status (Hindsight, Groq, GitHub, API URL) is blended with personal account security (password change, sign out) and duplicates data already shown in `ProfilePage`, `CompactSystemHealth`, and `AccountMenu`. |
| **AI Agent (`/agent`)** | `frontend/src/pages/AgentPage.tsx` | `PageHeader` description still leads with `"Remember → Recall → Learn → Reuse: evaluate problems against Hindsight memories & code before deciding to REUSE, ADAPT, or CREATE."` | Repeats the lifecycle slogan and internal jargon (`SQLite FTS5`, `Hindsight`) in primary copy. Functional workflow itself is solid. |
| **Projects (`/projects`, `/projects/:id`)** | `frontend/src/pages/ProjectsPage.tsx`, `ProjectDetailPage.tsx` | Lists projects and hosts repository linking, code indexing, explorer, and PR entry points. | Clean structure; currently overloaded as a landing target for sidebar `?intent=` redirects. |
| **Memories & Inbox (`/memories`, `/inbox`)** | `frontend/src/pages/MemoriesPage.tsx`, `KnowledgeInboxPage.tsx`, `CandidateReviewPage.tsx` | Clear separation between approved persistent memories and pending human-reviewed ingestion candidates. | Solid product model; sidebar label `"Engineering Memories"` can be tightened to `"Memories"` to match the rest of the workspace. |
| **Profile (`/profile`)** | `frontend/src/pages/ProfilePage.tsx` | Account identity, display name editing, read-only email notice, security/GitHub links. | Clear purpose, but duplicated by the account summary table inside `SettingsPage`. |
| **Search (`/search`)** | `frontend/src/pages/SearchPage.tsx` | Dedicated 3-mode search page (Keyword, Semantic Memory Recall, Code Search). | Valuable deep-search destination; should remain reachable via Universal Search / direct link without crowding the primary sidebar group. |

### 2. Duplicated or Unnecessary Elements Found

1. **Platform / API Status appears in 3 places:** Dashboard `PageHeader` (`"Platform Online"`), Sidebar footer (`"API Connected"`), and Dashboard `CompactSystemHealth` (`"Connected"`).
2. **Account Identity & Sign Out appear in 3 places:** Top-right `AccountMenu`, Sidebar bottom card, and `SettingsPage` account table.
3. **Integration Diagnostics appear in 2 places:** Dashboard `CompactSystemHealth` and `SettingsPage` `Client Runtime Configuration`.
4. **Product philosophy / marketing text appears in 3 places:** Sidebar header tagline, Dashboard `MemoryLifecycleHero` (`"Your Engineering Memory, At a Glance."` + 4-step diagram), and `AgentPage` subtitle.
5. **Search entry appears in 3 places:** Top bar Universal Search (`Ctrl/⌘K`), Sidebar `"Search Memory & Code"`, and Dashboard `QuickActionsPanel`.

### 3. Navigation & Label Friction

- `"Dashboard"` → feels generic/monitoring-oriented; **`Home`** better reflects a daily developer workspace.
- `"Engineering Memories"` → unnecessarily long in a 256px sidebar; **`Memories`** is crisp and scannable.
- `"Developer Profile"` → **`Profile`**.
- `"Intelligence"` group mixes search, AI chat, code browsing, and PRs. Splitting **`Development`** (`Code & Pull Requests`, `AI Agent`) from **`Workspace`** makes the developer mental model clearer.
- Splitting `"Repository Explorer"` and `"Pull Requests"` into two sidebar links that both bounce through `/projects?intent=...` creates awkward intermediate clicks when a user already has a primary linked repo.

---

## B. Proposed Information Architecture

Keep all existing routes alive (zero broken deep links or bookmarks) while simplifying the visible sidebar to **4 tight groups** and **9 items**:

```text
DEVRECALL                        [Sidebar Header]
v0.2 · Online                    (subtle live dot + version)

WORKSPACE
  Home                           /
  Projects                       /projects
  Memories                       /memories
  Knowledge Inbox                /inbox

DEVELOPMENT
  Code & Pull Requests           /projects/:primaryId/repository  (or /projects?intent=explorer when unlinked; sub-tabs switch Code / PRs)
  AI Agent                       /agent

SYSTEM
  Integrations                   /integrations   (new route — houses existing status & diagnostics)

PREFERENCES
  Settings                       /settings       (account security, theme/preferences, links to Profile & About)
  About DEVRECALL                /about          (new route — houses tagline + 4-step philosophy)

---
Recently Viewed (compact, max 4–5 items, existing localStorage history)
```

### Key IA Decisions
- **`Profile`** remains accessible from the top-right `AccountMenu` (and from `Settings`), removing the duplicate bottom-sidebar user card + extra Sign Out button.
- **`Search`** stays prominent in the persistent top bar (`Ctrl/⌘K` Universal Search) and remains reachable at `/search` (plus `"Open full search →"` inside the modal).
- **`/projects/:projectId/pull-requests` and `/projects/:projectId/repository`** both remain intact as real routes; a lightweight contextual tab strip (`Code` | `Pull Requests`) connects them so `"Code & Pull Requests"` works seamlessly in one sidebar slot.
- **Zero privacy/admin expansion:** No global user activity monitoring, no cross-user visibility, and no shared admin dashboard.

---

## C. Dashboard Redesign (`Home` — `/`)

Replace the 6-section monitoring dashboard with a calm, focused developer workspace inspired by Linear's clarity and Raycast's command speed — **distinctly DEVRECALL**.

### Proposed Wireframe Layout

```text
+------------------------------------------------------------------------+
|  Good morning, <Name>                           [+ New Memory] [Ask AI]|
|  Your active projects, recent work, and engineering context.           |
+------------------------------------------------------------------------+
|                                                                        |
|  [ 🔍 Search memories, code, projects, PRs...                Ctrl K ]  |
|                                                                        |
+------------------------------------------------------------------------+
|  RECENT & PINNED WORKSPACE                       Projects  |  View all |
|  +-----------------------------+  +-----------------------------+      |
|  | devrecall                   |  | (Second project card, or    |      |
|  | madhan-drawing8-alt/DEV-... |  |  subtle dashed "New project"|      |
|  | 113 files indexed · PR #1   |  |  slot when < 2 projects)    |      |
|  | [Code] [PRs] [Memories]     |  +-----------------------------+      |
|  +-----------------------------+                                       |
+------------------------------------------------------------------------+
|  RECENTLY VIEWED                      |  RECENT ACTIVITY               |
|  · OAuthCallbackLogFilter  logging.py |  · Memory added · 2h ago       |
|  · JWT token refresh fix   Memory     |  · Agent REUSE · 5h ago        |
|  · PR #1: M6 verification  PR         |  · Repo indexed · Yesterday    |
+---------------------------------------+--------------------------------+
```

### What Gets Removed From Home (Moved, Not Deleted)
- `MemoryLifecycleHero` (`"Your Engineering Memory, At a Glance."`, tagline banner, `Remember → Recall → Learn → Reuse` diagram) → moved to **`/about`**.
- `"Platform Online"` header badge → moved beside brand/version in sidebar (`DEVRECALL / v0.2 · Online`).
- `CompactSystemHealth` panel & expandable diagnostics → moved to **`/integrations`**.
- 5-card `MissionMetricsGrid` → removed as a standalone KPI strip; only actionable context (e.g., indexed file count, open PRs, pending inbox items) appears inline on project cards or empty states.
- Heavy 4-card `QuickActionsPanel` → distilled into **2 compact header actions** (`+ New Memory`, `Ask Agent`) plus the central search bar.

### Empty State (New User / 0 Projects — e.g., fresh Railway workspace)
A single clean centered panel with clear first actions:
- Headline: `"Set up your workspace"`
- Action 1 (primary): **`Create a project`**
- Action 2 (secondary): **`Connect GitHub`** (links to `/integrations`)
- Action 3 (tertiary): **`Upload a document`** (links to `/inbox`)

### API Call Efficiency Gain
Current `DashboardPage` triggers **7 parallel API calls** on every mount. The redesigned `Home` needs only **3–4 lightweight calls** (`fetchProjects`, `fetchDashboardStats`, `fetchAgentRuns(pageSize=5)` — reusing `backend` health already loaded by `useBackendHealth()`), cutting load chatter and removing redundant `fetchAgentStatus` / `fetchGitHubStatus` calls from the primary screen.

---

## D. Integrations Page (`/integrations`)

Move `CompactSystemHealth` + the runtime status portion of `SettingsPage` into a clean, single-column operational status page (no heavy monitoring charts).

### Sections

1. **Header:** `Integrations` · subtitle `"Connectivity and operational status for your connected services."` · `[Refresh Status]` button.
2. **Core Platform (single clean list container, hairline dividers):**
   - **Backend API** — Connected / Degraded / Offline + latency (`ms`).
   - **Database (SQLite)** — Connected / Error (distinct from Backend API reachability).
   - **Hindsight Cloud** — Connected (`v1.3.x`) / Disabled / Degraded / Unreachable + memory sync counts from existing `stats.memory_sync` (`synced`, `pending`, `failed`, `pending cleanup`) with link to `/memories` if any items need attention.
   - **AI Provider (Groq)** — Available (`provider · model`) / Unconfigured / Disabled (from `GET /api/agent/status`).
3. **Developer Tools:**
   - **GitHub Connection** — Reuses the existing `GitHubConnectionCard` directly (avatar, `@username`, read-only permissions, installation refresh, disconnect confirmation, OAuth callback banner handling — redirect target updated safely or mirrored between `/settings` and `/integrations`).
   - **Repository Indexing** — Compact summary of linked repositories and index state (`Indexed`, `Indexing…`, `Waiting to Index`, `Indexing Failed`) with links into project settings.
4. **Technical Diagnostics (collapsed by default):**
   - Expandable `<details>`-style disclosure showing: `API_BASE_URL`, backend version, environment, last check timestamp, and raw integration states. Zero secrets ever displayed.

### Distinction: Connected vs. Healthy
Every row explicitly differentiates **Configured / Connected** (e.g., credentials present / OAuth active) from **Healthy / Operational** (e.g., live readiness ping passed), and reports honest `"Unavailable"` / `"Status unknown"` when the backend is offline rather than defaulting to green.

---

## E. About DEVRECALL Page (`/about`)

A calm, editorial product-information page (not a marketing landing page).

### Structure
1. **Header Lockup:** DEVRECALL logo mark, **`DEVRECALL`**, tagline *"Your team's experience. Every developer's advantage."*
2. **Purpose (2–3 sentences):** Plain explanation of what DEVRECALL is — a persistent engineering memory workspace that helps developers preserve lessons, recall relevant solutions and repository code, record real outcomes, and reuse proven approaches.
3. **How DEVRECALL Works (reuses content from `MemoryLifecycleHero`, refined with calmer borders):**
   - `01` **Remember** — Capture engineering experiences.
   - `02` **Recall** — Find relevant memories and code.
   - `03` **Learn** — Record whether recommendations worked.
   - `04` **Reuse** — Apply proven engineering knowledge.
4. **Key Capabilities (simple 2×2 text grid, no loud icon boxes):**
   - Persistent Engineering Memory (SQLite + Hindsight Cloud)
   - Code & Pull Request Intelligence (read-only GitHub + FTS5)
   - Evidence-Grounded AI Agent (`REUSE` / `ADAPT` / `CREATE`)
   - Human-Reviewed Knowledge Inbox (notes, PR drafts, `.md`/`.txt`/`.pdf`)
5. **Version & Privacy Footer:** `v0.2` · Read-only repository access · Private-code consent enforced · Strict per-user project isolation.

---

## F. Visual Design System

Retain DEVRECALL's existing dark identity while removing visual noise and tightening hierarchy.

| Token | Current Usage | Proposed Role |
| :--- | :--- | :--- |
| **Canvas (`bg-canvas`)** | `#090b0f` | Primary page background (unchanged). |
| **Surface (`bg-surface`)** | `#0c0f15` / `#10131a` / `zinc-900/50` | Standardize on **2 surface tiers**: `#0d1016` (sidebar, header, flat containers) and `#12161f` (elevated modals, popovers, dropdowns). |
| **Borders** | `zinc-800/80` + nested inner borders | Use **hairline dividers** (`border-zinc-800/70`) inside lists instead of card-inside-card-inside-card nesting. |
| **Primary Accent** | `indigo-500` / `indigo-400` | Reserve strictly for primary CTAs, active focus rings, and links. |
| **Semantic Status** | Emerald / Amber / Rose / Zinc | Use tiny **6px–8px dots** or concise text labels instead of oversized filled badges whenever possible. |
| **Typography** | Inter (UI) + JetBrains Mono (code/meta) | Keep both. Tighter hierarchy: Page title `20px–22px semibold`, section heading `11px semibold uppercase tracking-wider text-zinc-500`, body `13px–14px`, metadata/paths `12px mono`. |
| **Spacing** | `space-y-6` + heavy `p-5/p-6` cards | Increase breathing room *between* major sections (`space-y-8`) while reducing padding *inside* rows (`py-2.5 px-3.5`). |
| **Sidebar Brand Status** | Bottom box + Dashboard badge | Directly under `DEVRECALL`: `v0.2 · ● Online` (subdued `11px`, emerald=online, amber=degraded, rose=offline, zinc=checking; uses existing `useBackendHealth()` — **zero extra polling**). |
| **Navigation Active State** | `border-zinc-800 bg-zinc-800/70` | Borderless soft fill `bg-zinc-800/75 text-zinc-100` with subtle left accent or crisp icon contrast. |
| **Responsive Behaviour** | Drawer `< lg`, sticky `>= lg` | Keep existing drawer behavior and `Escape` close handler. On mobile, keep top bar to `[Menu] [Search] [Avatar]` — no extra status text crowding narrow screens. |

---

## G. Before / After Comparison

| Aspect | Before (Current) | After (Proposed) |
| :--- | :--- | :--- |
| **Dashboard Focus** | Product explanation + 5 KPIs + 4 quick action cards + activity + workspace + diagnostics | Greeting + Search + Active Projects + Recent Items/Activity |
| **Above-the-Fold Clarity** | Marketing hero fills top half; actual work sits below the fold | Search and active projects immediately visible on first screen |
| **Platform Status** | Repeated in 3 places (`Dashboard`, `Sidebar footer`, `Diagnostics`) | Single subtle indicator in sidebar brand header + full detail in `/integrations` |
| **Account Controls** | Duplicated in `AccountMenu`, `Sidebar footer`, and `Settings` | Single home in `AccountMenu` (header) + full settings in `/settings` |
| **Sidebar Density** | 10 items + tagline + profile card + footer status box | 9 scannable items across 4 clean groups; more room for Recently Viewed |
| **System Diagnostics** | Lives on Dashboard AND partially inside Settings | Dedicated, calm `/integrations` page with collapsible technical diagnostics |
| **Lifecycle Philosophy** | Repeated on Dashboard and AI Agent subtitle | Focused editorial `/about` page |
| **API Calls on `/` Load** | 7 parallel calls | 3–4 calls (reusing `useBackendHealth`) |

---

## H. Implementation Plan (Small, Independently Verifiable Tasks)

| Step | Task | Reusable Existing Pieces | Files to Change / Create | Effort |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Sidebar & Brand Status Consolidation** | `useBackendHealth`, `useRecentHistory`, `AccountMenu` | `Sidebar.tsx`, `AppLayout.tsx` | Small |
| **2** | **Add `/about` Page** | Content from `MemoryLifecycleHero.tsx`, `PageHeader.tsx` | New `pages/AboutPage.tsx`, route in `App.tsx` | Small |
| **3** | **Add `/integrations` Page** | `CompactSystemHealth.tsx`, `GitHubConnectionCard.tsx`, `useBackendHealth` | New `pages/IntegrationsPage.tsx`, route in `App.tsx`, trim runtime table from `SettingsPage.tsx` | Medium |
| **4** | **Simplify Dashboard (`Home`)** | `EngineeringActivityFeed.tsx`, `useRecentHistory`, `ProjectFormModal`, `ExperienceFormModal`, `ExperienceDetailModal` | `DashboardPage.tsx` (remove hero, metrics strip, diagnostics, big action cards; add search bar + compact project cards + empty state) | Medium |
| **5** | **Refine Settings & Agent Copy** | `ChangePasswordCard.tsx` | `SettingsPage.tsx`, `AgentPage.tsx` (remove repeated lifecycle slogan), `MemoriesPage.tsx` / `PageHeader.tsx` copy polish | Small |
| **6** | **Contextual Code & PR Tabs** | `RepositoryExplorerPage.tsx`, `PullRequestIntelligencePage.tsx` | Lightweight shared tab bar linking `/repository` ↔ `/pull-requests` | Small |
| **7** | **Regression Verification** | Existing Vitest, `tsc`, Vite build | Verify `documentUpload.test.tsx`, `knowledgeInbox.test.tsx`, `Ctrl/⌘K` search, OAuth redirect handling, mobile drawer | Small |

**Total Estimated Effort:** ~1–2 focused engineering sessions (purely frontend; zero backend or database changes required).

---

## I. Risk Assessment

| Area | Risk | Mitigation |
| :--- | :--- | :--- |
| **Existing Routes & Deep Links** | Changing sidebar paths could break bookmarks or tests. | Keep **every existing route** (`/`, `/projects`, `/projects/:id`, `/projects/:id/repository`, `/projects/:id/pull-requests`, `/memories`, `/inbox`, `/inbox/:candidateId`, `/search`, `/agent`, `/profile`, `/settings`) intact. Add `/integrations` and `/about` purely additively. |
| **GitHub OAuth Callback Redirect** | Backend currently redirects OAuth callbacks to `/settings?github=...`. | Keep `SettingsPage` handling `?github=` redirects **or** pass a clean notice/link to `/integrations#github` without changing backend `GITHUB_FRONTEND_RETURN_URL` unless explicitly requested later. |
| **Authentication & Isolation** | Moving account controls out of Sidebar must not drop Logout confirmation. | Preserve `AccountMenu` (with `ConfirmDialog` logout revocation) persistently in `AppLayout` top bar across all authenticated screens. |
| **Universal Search (`Ctrl/⌘K`)** | Removing `"Search Memory & Code"` from the sidebar might reduce discoverability for mouse users. | Keep the prominent search button in the top bar **and** add a primary search bar directly on `Home`. Preserve `/search` route and keyboard shortcuts untouched. |
| **Knowledge Inbox & AI Agent** | T4/T6 and T3 workflows must remain one click away. | Both remain top-level sidebar destinations (`Knowledge Inbox`, `AI Agent`) with zero API/logic changes. |
| **Integrations Diagnostics** | Risk of showing stale or fake green status if API calls fail. | Continue binding directly to `useBackendHealth`, `fetchAgentStatus`, and `fetchGitHubStatus` with honest `"Unavailable"` / `"Checking…"` states; do not add aggressive background polling. |
| **Mobile / Responsive Layout** | Drawer width, search bar truncation, and stacked activity panels. | Test at `375px`, `768px`, `1280px`, and `1440px` after Step 4. |

---

## Final Decision Gate

- **Recommended redesign direction:** Consolidate DEVRECALL into a **quiet, Linear/Raycast-inspired developer workspace** where `Home` puts **search, projects, recent items, and activity** first, while moving product explanation to `/about` and system diagnostics to `/integrations`.
- **Highest-impact changes:**
  1. Strip marketing hero, KPI grid, and diagnostics panel out of `DashboardPage` (`Home`).
  2. Move `"Platform Online"` into the sidebar brand header (`v0.2 · Online`) and drop duplicate status/account boxes.
  3. Create `/integrations` (houses `GitHubConnectionCard` + live backend/Hindsight/Groq/sync status) and `/about` (houses tagline + 4-step lifecycle).
- **Implementation effort estimate:** Low–medium (~1–2 focused sessions, **frontend-only**, zero backend/DB/API changes).
- **Potential risks:** Minor risk around GitHub OAuth return URLs pointing to `/settings?github=...` (mitigated by keeping callback handling on `/settings` and linking seamlessly) and preserving easy mouse access to `/search` (mitigated by keeping search prominent in the top bar and on `Home`).
- **Recommended implementation order:** `Sidebar & Brand Status` → `/about` → `/integrations` → `Home` Dashboard → `Settings/Agent` copy cleanup → `Code & PRs` tab link → full Vitest / `tsc` / build verification.
- **What should remain unchanged:** All backend FastAPI routes, SQLite schema/migrations, Hindsight Cloud sync/outbox, Groq AI Agent logic, GitHub App OAuth & private-code consent gates, Knowledge Inbox approval lifecycle, document upload extraction, authentication/session revocation, and `Ctrl/⌘K` Universal Search engine.

*Awaiting explicit approval before modifying any application source files.*
