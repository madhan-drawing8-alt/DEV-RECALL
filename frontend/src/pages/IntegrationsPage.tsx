import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { GitHubConnectionCard } from "../components/github/GitHubConnectionCard";
import { PageHeader } from "../components/ui/PageHeader";
import type { BackendHealthState } from "../hooks/useBackendHealth";
import {
  API_BASE_URL,
  fetchAgentStatus,
  fetchDashboardStats,
  fetchProjects,
} from "../services/api";
import type {
  AgentStatusResponse,
  DashboardStatsResponse,
  GitHubStatusResponse,
  Project,
} from "../types/api";
import { getRepositoryIndexStatusMeta } from "../utils/statusLabels";

interface IntegrationsPageProps {
  backend: BackendHealthState;
}

type StatusTone = "ok" | "warn" | "error" | "muted";

interface ServiceRow {
  name: string;
  stateLabel: string;
  tone: StatusTone;
  detail: string;
  action?: { label: string; to: string };
}

function dotClassForTone(tone: StatusTone): string {
  switch (tone) {
    case "ok":
      return "bg-emerald-400";
    case "warn":
      return "bg-amber-400";
    case "error":
      return "bg-rose-400";
    default:
      return "bg-zinc-500";
  }
}

function textClassForTone(tone: StatusTone): string {
  switch (tone) {
    case "ok":
      return "text-emerald-300";
    case "warn":
      return "text-amber-300";
    case "error":
      return "text-rose-300";
    default:
      return "text-zinc-400";
  }
}

export function IntegrationsPage({ backend }: IntegrationsPageProps) {
  const [agentStatus, setAgentStatus] = useState<AgentStatusResponse | null>(
    null,
  );
  const [agentError, setAgentError] = useState(false);

  const [githubStatus, setGithubStatus] = useState<GitHubStatusResponse | null>(
    null,
  );
  const [githubRefreshTrigger, setGithubRefreshTrigger] = useState(0);

  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [statsError, setStatsError] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsError, setProjectsError] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    const [agentRes, statsRes, projectsRes] = await Promise.allSettled([
      fetchAgentStatus(signal),
      fetchDashboardStats(signal),
      fetchProjects(1, 50, signal),
    ]);

    if (signal?.aborted) {
      return;
    }

    if (agentRes.status === "fulfilled") {
      setAgentStatus(agentRes.value);
      setAgentError(false);
    } else {
      setAgentStatus(null);
      setAgentError(true);
    }

    if (statsRes.status === "fulfilled") {
      setStats(statsRes.value);
      setStatsError(false);
    } else {
      setStats(null);
      setStatsError(true);
    }

    if (projectsRes.status === "fulfilled") {
      setProjects(projectsRes.value.items);
      setProjectsError(false);
    } else {
      setProjects([]);
      setProjectsError(true);
    }

    setIsLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleRefreshAll = () => {
    void backend.refresh();
    void loadData();
    setGithubRefreshTrigger((n) => n + 1);
  };

  const isBusy =
    backend.connectionState === "checking" || backend.isRefreshing || isLoading;

  const backendRow: ServiceRow = (() => {
    switch (backend.connectionState) {
      case "connected":
        return {
          name: "Backend API",
          stateLabel: "Healthy",
          tone: "ok",
          detail:
            backend.latencyMs !== null
              ? `FastAPI responded in ${backend.latencyMs} ms`
              : "FastAPI responding normally",
        };
      case "degraded":
        return {
          name: "Backend API",
          stateLabel: "Degraded",
          tone: "warn",
          detail: backend.errorMessage || "API reachable, health check degraded",
        };
      case "offline":
        return {
          name: "Backend API",
          stateLabel: "Offline",
          tone: "error",
          detail: backend.errorMessage || "Unable to reach FastAPI backend",
        };
      default:
        return {
          name: "Backend API",
          stateLabel: "Checking",
          tone: "muted",
          detail: "Verifying API connectivity...",
        };
    }
  })();

  const databaseRow: ServiceRow = (() => {
    if (backend.connectionState === "offline") {
      return {
        name: "Database (SQLite)",
        stateLabel: "Unavailable",
        tone: "error",
        detail: "Cannot verify while backend API is offline",
      };
    }
    if (!backend.health) {
      return {
        name: "Database (SQLite)",
        stateLabel: "Checking",
        tone: "muted",
        detail: "Checking database connection...",
      };
    }
    if (backend.health.database === "connected") {
      return {
        name: "Database (SQLite)",
        stateLabel: "Connected",
        tone: "ok",
        detail: "Primary source of truth active",
      };
    }
    return {
      name: "Database (SQLite)",
      stateLabel: "Error",
      tone: "error",
      detail: "Database connectivity check failed",
    };
  })();

  const hindsightRow: ServiceRow = (() => {
    if (backend.connectionState === "offline") {
      return {
        name: "Hindsight Cloud",
        stateLabel: "Unavailable",
        tone: "error",
        detail: "Cannot verify while backend API is offline",
      };
    }
    if (!backend.health) {
      return {
        name: "Hindsight Cloud",
        stateLabel: "Checking",
        tone: "muted",
        detail: "Checking persistent memory service...",
      };
    }
    switch (backend.health.hindsight) {
      case "connected":
        return {
          name: "Hindsight Cloud",
          stateLabel: "Healthy",
          tone: "ok",
          detail: backend.health.hindsight_version
            ? `Server v${backend.health.hindsight_version} · Semantic recall ready`
            : "Connected and ready for semantic recall",
        };
      case "disabled":
        return {
          name: "Hindsight Cloud",
          stateLabel: "Disabled",
          tone: "muted",
          detail: "SQLite-only storage active",
        };
      case "degraded":
        return {
          name: "Hindsight Cloud",
          stateLabel: "Degraded",
          tone: "warn",
          detail: "Partial connectivity · SQLite remains active",
        };
      case "unreachable":
        return {
          name: "Hindsight Cloud",
          stateLabel: "Unreachable",
          tone: "error",
          detail: "Temporary outage · New memories remain safely queued in SQLite",
        };
    }
  })();

  const llmRow: ServiceRow = (() => {
    if (backend.connectionState === "offline") {
      return {
        name: "AI Provider",
        stateLabel: "Unavailable",
        tone: "error",
        detail: "Cannot verify while backend API is offline",
      };
    }
    if (isLoading && !agentStatus && !agentError) {
      return {
        name: "AI Provider",
        stateLabel: "Checking",
        tone: "muted",
        detail: "Checking configured LLM provider...",
      };
    }
    if (agentError || !agentStatus) {
      return {
        name: "AI Provider",
        stateLabel: "Unavailable",
        tone: "error",
        detail: "Unable to read AI provider status",
      };
    }
    switch (agentStatus.llm_status) {
      case "ready":
        return {
          name: "AI Provider",
          stateLabel: "Configured",
          tone: "ok",
          detail: `${agentStatus.llm_provider} · ${agentStatus.llm_model}`,
        };
      case "unconfigured":
        return {
          name: "AI Provider",
          stateLabel: "Not configured",
          tone: "warn",
          detail: `Missing: ${agentStatus.missing_config.join(", ") || "LLM_API_KEY"}`,
        };
      case "disabled":
        return {
          name: "AI Provider",
          stateLabel: "Disabled",
          tone: "muted",
          detail: "LLM analysis is turned off on the backend",
        };
    }
  })();

  const memorySync = stats?.memory_sync ?? null;
  const syncRow: ServiceRow = (() => {
    if (backend.connectionState === "offline") {
      return {
        name: "Memory Synchronization",
        stateLabel: "Unavailable",
        tone: "error",
        detail: "Backend API offline",
      };
    }
    if (statsError || !memorySync) {
      return {
        name: "Memory Synchronization",
        stateLabel: isLoading ? "Checking" : "Unavailable",
        tone: isLoading ? "muted" : "warn",
        detail: isLoading
          ? "Loading sync counts..."
          : "Sync summary unavailable",
      };
    }
    const {
      synced_count,
      pending_count,
      failed_count,
      pending_cleanup_count,
      last_synced_at,
    } = memorySync;
    const parts = [
      `${synced_count} synced`,
      pending_count > 0 ? `${pending_count} pending` : null,
      failed_count > 0 ? `${failed_count} failed` : null,
      pending_cleanup_count > 0 ? `${pending_cleanup_count} cleanup queued` : null,
      last_synced_at
        ? `last ${new Date(last_synced_at).toLocaleString()}`
        : null,
    ].filter(Boolean);

    if (failed_count > 0) {
      return {
        name: "Memory Synchronization",
        stateLabel: "Needs attention",
        tone: "warn",
        detail: parts.join(" · "),
        action: { label: "Review in Memories", to: "/memories" },
      };
    }
    if (pending_count > 0 || pending_cleanup_count > 0) {
      return {
        name: "Memory Synchronization",
        stateLabel: "Syncing",
        tone: "warn",
        detail: parts.join(" · "),
        action: { label: "View Memories", to: "/memories" },
      };
    }
    return {
      name: "Memory Synchronization",
      stateLabel: "Up to date",
      tone: "ok",
      detail: parts.join(" · ") || "No experiences queued",
    };
  })();

  const coreRows: ServiceRow[] = [
    backendRow,
    databaseRow,
    hindsightRow,
    llmRow,
    syncRow,
  ];

  const linkedProjects = projects.filter((p) => Boolean(p.github_link));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Integrations"
        description="Operational status for your connected services, memory sync, and repositories."
        actions={
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={isBusy}
            className="inline-flex items-center gap-2 rounded-md border border-zinc-800 bg-[#0d1016] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {isBusy ? "Refreshing..." : "Refresh Status"}
          </button>
        }
      />

      {/* Core Platform Services */}
      <section aria-label="Core platform services" className="space-y-3">
        <h2 className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
          Core Services
        </h2>
        <div className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/70 bg-[#0d1016]">
          {coreRows.map((row) => (
            <div
              key={row.name}
              className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-100">{row.name}</p>
                <p className="mt-0.5 text-xs text-zinc-500">{row.detail}</p>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                {row.action ? (
                  <Link
                    to={row.action.to}
                    className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    {row.action.label}
                  </Link>
                ) : null}
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${textClassForTone(row.tone)}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${dotClassForTone(row.tone)}`}
                  />
                  {row.stateLabel}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* GitHub Connection */}
      <section id="github" aria-label="GitHub connection" className="space-y-3">
        <h2 className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
          Source Control
        </h2>
        <GitHubConnectionCard
          oauthBanner={null}
          onDismissBanner={() => {}}
          onStatusChange={setGithubStatus}
          refreshTrigger={githubRefreshTrigger}
        />
      </section>

      {/* Repository Indexing */}
      <section aria-label="Repository indexing" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
            Repository Indexing
          </h2>
          <Link
            to="/projects"
            className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
          >
            Manage in Projects
          </Link>
        </div>

        <div className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/70 bg-[#0d1016]">
          {projectsError ? (
            <p className="px-4 py-4 text-xs text-amber-300">
              Unable to load repository indexing status.
            </p>
          ) : linkedProjects.length === 0 ? (
            <p className="px-4 py-4 text-xs text-zinc-500">
              No repositories linked yet. Link a repository from a project to
              enable code indexing.
            </p>
          ) : (
            linkedProjects.map((project) => {
              const link = project.github_link!;
              const meta = getRepositoryIndexStatusMeta(link.index_status);
              const tone: StatusTone =
                meta.variant === "success"
                  ? "ok"
                  : meta.variant === "warning"
                    ? "warn"
                    : meta.variant === "error"
                      ? "error"
                      : "muted";
              return (
                <div
                  key={project.id}
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/projects/${project.id}/repository`}
                        className="font-mono text-xs font-medium text-zinc-200 hover:text-indigo-300"
                      >
                        {link.full_name}
                      </Link>
                      <span className="text-[11px] text-zinc-500">
                        {project.name}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                      {link.indexed_files_count}{" "}
                      {link.indexed_files_count === 1 ? "file" : "files"} ·{" "}
                      {link.indexed_chunks_count}{" "}
                      {link.indexed_chunks_count === 1 ? "chunk" : "chunks"}
                      {link.last_indexed_at
                        ? ` · indexed ${new Date(link.last_indexed_at).toLocaleString()}`
                        : ""}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${textClassForTone(tone)}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${dotClassForTone(tone)}`}
                    />
                    {meta.label}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Expandable Technical Diagnostics */}
      <section aria-label="Technical diagnostics" className="border-t border-zinc-800/70 pt-6">
        <button
          type="button"
          aria-expanded={showDiagnostics}
          onClick={() => setShowDiagnostics((prev) => !prev)}
          className="inline-flex items-center gap-2 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-200"
        >
          Technical Diagnostics
          {showDiagnostics ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>

        {showDiagnostics ? (
          <dl className="mt-4 divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/70 bg-[#0d1016] text-xs">
            <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-zinc-500">Backend API Base URL</dt>
              <dd className="break-all font-mono text-zinc-300">
                {API_BASE_URL}
              </dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-zinc-500">Environment &amp; Version</dt>
              <dd className="font-mono text-zinc-300">
                {backend.health?.environment ?? "unknown"} · v
                {backend.health?.version ?? "0.2.0"}
              </dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-zinc-500">Database Dialect</dt>
              <dd className="font-mono text-zinc-300">
                {backend.overview?.database_dialect ?? "sqlite"} (
                {backend.health?.database ?? "unknown"})
              </dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-zinc-500">GitHub Status</dt>
              <dd className="font-mono text-zinc-300">
                {githubStatus?.status ?? "unknown"}
                {githubStatus?.connected && githubStatus.github_login
                  ? ` (@${githubStatus.github_login})`
                  : ""}
              </dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-zinc-500">Last Health Check</dt>
              <dd className="font-mono text-zinc-300">
                {backend.lastCheckedAt
                  ? new Date(backend.lastCheckedAt).toLocaleTimeString()
                  : "Never"}
                {backend.latencyMs !== null ? ` (${backend.latencyMs} ms)` : ""}
              </dd>
            </div>
          </dl>
        ) : null}
      </section>
    </div>
  );
}
