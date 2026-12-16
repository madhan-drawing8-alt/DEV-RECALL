import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  RefreshCw,
  Server,
  ShieldOff,
} from "lucide-react";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import type { BackendHealthState } from "../hooks/useBackendHealth";
import { API_BASE_URL } from "../services/api";

interface DashboardPageProps {
  backend: BackendHealthState;
}

const SCHEMA_TABLES = [
  {
    name: "users",
    description: "Developer accounts and future identity mappings",
  },
  {
    name: "projects",
    description: "Codebases, repository metadata, and memory bank links",
  },
  {
    name: "engineering_experiences",
    description:
      "Implementations, bugs, decisions, limitations, and verified solutions",
  },
];

const DEFERRED_MODULES = [
  "Authentication & team RBAC",
  "Hindsight memory engine integration",
  "LLM inference & synthesis",
  "GitHub repository synchronization",
];

function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function DashboardPage({ backend }: DashboardPageProps) {
  const {
    connectionState,
    isRefreshing,
    health,
    overview,
    latencyMs,
    lastCheckedAt,
    errorMessage,
    refresh,
  } = backend;

  const isBusy = connectionState === "checking" || isRefreshing;

  const statusBadge = (() => {
    if (isRefreshing) {
      return <StatusBadge variant="neutral">Refreshing Health...</StatusBadge>;
    }
    switch (connectionState) {
      case "connected":
        return (
          <StatusBadge variant="success">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Backend Healthy
          </StatusBadge>
        );
      case "degraded":
        return (
          <StatusBadge variant="warning">
            <AlertTriangle className="h-3.5 w-3.5" />
            Backend Degraded
          </StatusBadge>
        );
      case "offline":
        return (
          <StatusBadge variant="error">
            <AlertTriangle className="h-3.5 w-3.5" />
            Backend Unreachable
          </StatusBadge>
        );
      default:
        return <StatusBadge variant="neutral">Checking Backend...</StatusBadge>;
    }
  })();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="System foundation status, SQLite schema readiness, and live FastAPI health diagnostics."
        badge={statusBadge}
        actions={
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={isBusy}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
            />
            {isBusy ? "Checking..." : "Refresh Health"}
          </button>
        }
      />

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
        <div className="flex flex-col gap-3 border-b border-zinc-800/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Backend Health &amp; API Connection
            </h2>
          </div>
          <code className="max-w-full break-all rounded bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400">
            GET {API_BASE_URL}/api/health
          </code>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className={`mt-4 rounded-lg border p-4 text-sm ${
              connectionState === "degraded"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            <p className="font-medium">
              {connectionState === "degraded"
                ? "FastAPI backend is running in a degraded state."
                : "Could not connect to the FastAPI backend."}
            </p>
            <p className="mt-1 text-xs opacity-90">{errorMessage}</p>
            {connectionState === "offline" ? (
              <p className="mt-2 font-mono text-xs opacity-80">
                Ensure uvicorn is running on {API_BASE_URL} and CORS allows this
                origin.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <p className="text-xs text-zinc-500">API Status</p>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {health ? health.status.toUpperCase() : connectionState.toUpperCase()}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {health ? `${health.service} v${health.version}` : "No response"}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <p className="text-xs text-zinc-500">SQLite Database</p>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {health ? health.database.toUpperCase() : "UNKNOWN"}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {overview
                ? `Dialect: ${overview.database_dialect}`
                : "SQLAlchemy session check"}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <p className="text-xs text-zinc-500">Environment</p>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {health ? health.environment : "—"}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Latency: {latencyMs !== null ? `${latencyMs} ms` : "—"}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <p className="text-xs text-zinc-500">Last Checked</p>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {formatTimestamp(lastCheckedAt)}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Server time: {formatTimestamp(health?.timestamp ?? null)}
            </p>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
            <div className="flex items-center gap-2.5">
              <Database className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Database Schema &amp; Live Counts
              </h2>
            </div>
            <StatusBadge variant="info">SQLite + SQLAlchemy</StatusBadge>
          </div>

          <div className="mt-4 space-y-3">
            {SCHEMA_TABLES.map((table) => {
              const count =
                overview?.counts[table.name as keyof typeof overview.counts];
              return (
                <div
                  key={table.name}
                  className="flex items-center justify-between rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-4 py-3"
                >
                  <div className="pr-4">
                    <p className="font-mono text-xs font-semibold text-zinc-200">
                      {table.name}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      {table.description}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-semibold text-zinc-100">
                      {count !== undefined ? count : "—"}
                    </p>
                    <p className="text-[11px] text-zinc-500">records</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
            <div className="flex items-center gap-2.5">
              <Server className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Phase 1 Foundation Boundaries
              </h2>
            </div>
            <StatusBadge variant="neutral">Phase 1 Active</StatusBadge>
          </div>

          <p className="mt-4 text-sm text-zinc-400">
            DEVRECALL is currently running the Phase 1 foundation: REST API
            scaffolding, relational SQLite schema, and dark-mode developer UI
            shell. The modules below are intentionally unimplemented until later
            phases.
          </p>

          <ul className="mt-4 space-y-2.5">
            {DEFERRED_MODULES.map((item) => (
              <li
                key={item}
                className="flex items-center justify-between rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-4 py-2.5 text-xs text-zinc-300"
              >
                <span className="flex items-center gap-2">
                  <ShieldOff className="h-3.5 w-3.5 text-zinc-500" />
                  {item}
                </span>
                <span className="font-mono text-[11px] text-zinc-500">
                  Not enabled
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
