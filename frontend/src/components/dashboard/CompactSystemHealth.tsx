import { useState } from "react";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import type { BackendHealthState } from "../../hooks/useBackendHealth";
import { API_BASE_URL } from "../../services/api";
import type {
  AgentStatusResponse,
  GitHubStatusResponse,
} from "../../types/api";
import { StatusBadge } from "../ui/StatusBadge";

interface CompactSystemHealthProps {
  backend: BackendHealthState;
  agentStatus: AgentStatusResponse | null;
  agentStatusError: boolean;
  githubStatus: GitHubStatusResponse | null;
  githubStatusError: boolean;
  isCheckingIntegrations: boolean;
  onRefreshAll: () => void;
}

type IntegrationBadge = {
  label:
    | "Connected"
    | "Available"
    | "Needs attention"
    | "Not configured"
    | "Unavailable"
    | "Checking...";
  variant: "success" | "warning" | "error" | "neutral";
  detail: string;
};

function getBackendSummary(backend: BackendHealthState): IntegrationBadge {
  switch (backend.connectionState) {
    case "connected":
      return {
        label: "Connected",
        variant: "success",
        detail: backend.latencyMs !== null ? `${backend.latencyMs} ms` : "FastAPI + SQLite",
      };
    case "degraded":
      return {
        label: "Needs attention",
        variant: "warning",
        detail: "SQLite check degraded",
      };
    case "offline":
      return {
        label: "Unavailable",
        variant: "error",
        detail: "FastAPI unreachable",
      };
    default:
      return {
        label: "Checking...",
        variant: "neutral",
        detail: "Verifying API",
      };
  }
}

function getHindsightSummary(backend: BackendHealthState): IntegrationBadge {
  if (backend.connectionState === "offline") {
    return {
      label: "Unavailable",
      variant: "error",
      detail: "Backend API offline",
    };
  }
  if (!backend.health) {
    return {
      label: "Checking...",
      variant: "neutral",
      detail: "Checking memory service",
    };
  }

  switch (backend.health.hindsight) {
    case "connected":
      return {
        label: "Connected",
        variant: "success",
        detail: backend.health.hindsight_version
          ? `Cloud v${backend.health.hindsight_version}`
          : "Cloud memory ready",
      };
    case "disabled":
      return {
        label: "Not configured",
        variant: "neutral",
        detail: "Disabled (SQLite-only)",
      };
    case "degraded":
      return {
        label: "Needs attention",
        variant: "warning",
        detail: "Partial connectivity",
      };
    case "unreachable":
      return {
        label: "Unavailable",
        variant: "error",
        detail: "Cloud unreachable (SQLite active)",
      };
  }
}

function getLlmSummary(
  backend: BackendHealthState,
  agentStatus: AgentStatusResponse | null,
  agentStatusError: boolean,
  isChecking: boolean,
): IntegrationBadge {
  if (backend.connectionState === "offline") {
    return {
      label: "Unavailable",
      variant: "error",
      detail: "Backend API offline",
    };
  }
  if (isChecking && !agentStatus && !agentStatusError) {
    return {
      label: "Checking...",
      variant: "neutral",
      detail: "Checking AI provider",
    };
  }
  if (agentStatusError || !agentStatus) {
    return {
      label: "Unavailable",
      variant: "error",
      detail: "Agent status unavailable",
    };
  }

  switch (agentStatus.llm_status) {
    case "ready":
      return {
        label: "Available",
        variant: "success",
        detail: `${agentStatus.llm_provider} · ${agentStatus.llm_model}`,
      };
    case "unconfigured":
      return {
        label: "Not configured",
        variant: "warning",
        detail: "API key or model missing",
      };
    case "disabled":
      return {
        label: "Not configured",
        variant: "neutral",
        detail: "LLM integration disabled",
      };
  }
}

function isTokenExpired(expiresAt: string | null): boolean {
  if (!expiresAt) {
    return false;
  }
  const ms = new Date(expiresAt).getTime();
  return !Number.isNaN(ms) && ms <= Date.now();
}

function getGitHubSummary(
  backend: BackendHealthState,
  githubStatus: GitHubStatusResponse | null,
  githubStatusError: boolean,
  isChecking: boolean,
): IntegrationBadge {
  if (backend.connectionState === "offline") {
    return {
      label: "Unavailable",
      variant: "error",
      detail: "Backend API offline",
    };
  }
  if (isChecking && !githubStatus && !githubStatusError) {
    return {
      label: "Checking...",
      variant: "neutral",
      detail: "Checking GitHub App",
    };
  }
  if (githubStatusError || !githubStatus) {
    return {
      label: "Unavailable",
      variant: "error",
      detail: "GitHub status unavailable",
    };
  }
  if (!githubStatus.enabled || !githubStatus.configured) {
    return {
      label: "Not configured",
      variant: "neutral",
      detail: "App credentials not set",
    };
  }
  if (githubStatus.connected) {
    if (isTokenExpired(githubStatus.token_expires_at)) {
      return {
        label: "Needs attention",
        variant: "warning",
        detail: "GitHub session expired · Reconnect in Settings",
      };
    }
    return {
      label: "Connected",
      variant: "success",
      detail: githubStatus.github_login
        ? `@${githubStatus.github_login} (read-only)`
        : "GitHub account connected",
    };
  }
  return {
    label: "Needs attention",
    variant: "warning",
    detail: "App ready · Connect account",
  };
}

export function CompactSystemHealth({
  backend,
  agentStatus,
  agentStatusError,
  githubStatus,
  githubStatusError,
  isCheckingIntegrations,
  onRefreshAll,
}: CompactSystemHealthProps) {
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const backendBadge = getBackendSummary(backend);
  const hindsightBadge = getHindsightSummary(backend);
  const llmBadge = getLlmSummary(
    backend,
    agentStatus,
    agentStatusError,
    isCheckingIntegrations,
  );
  const githubBadge = getGitHubSummary(
    backend,
    githubStatus,
    githubStatusError,
    isCheckingIntegrations,
  );

  const items = [
    { name: "Backend API", status: backendBadge },
    { name: "Hindsight", status: hindsightBadge },
    { name: "Groq / AI Provider", status: llmBadge },
    { name: "GitHub Integration", status: githubBadge },
  ];

  const isBusy =
    backend.connectionState === "checking" || backend.isRefreshing;

  return (
    <section
      aria-label="System Integration Status"
      className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            System &amp; Integrations
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Live connectivity across storage, memory, AI reasoning, and source
            code access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefreshAll}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {isBusy ? "Checking..." : "Refresh Health"}
          </button>

          <button
            type="button"
            aria-expanded={showDiagnostics}
            onClick={() => setShowDiagnostics((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#0d1016] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
          >
            Technical Diagnostics
            {showDiagnostics ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <Link
            to="/settings"
            className="rounded-lg border border-zinc-800 bg-[#0d1016] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
          >
            Settings
          </Link>
        </div>
      </div>

      {/* Compact 4-service strip */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((item) => (
          <div
            key={item.name}
            className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800/70 bg-[#0d1016] px-3.5 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-200">{item.name}</p>
              <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                {item.status.detail}
              </p>
            </div>
            <div className="shrink-0">
              <StatusBadge variant={item.status.variant}>
                {item.status.label}
              </StatusBadge>
            </div>
          </div>
        ))}
      </div>

      {backend.errorMessage ? (
        <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          {backend.errorMessage}
        </div>
      ) : null}

      {/* Expandable secondary technical diagnostics */}
      {showDiagnostics ? (
        <div className="mt-4 border-t border-zinc-800/80 pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-400">
              Runtime Diagnostics
            </span>
            <span className="font-mono text-[11px] text-zinc-500">
              GET {API_BASE_URL}/api/health
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-zinc-800/70 bg-[#0d1016] p-3">
              <p className="text-[11px] text-zinc-500">API Status</p>
              <p className="mt-1 font-mono text-xs text-zinc-200">
                {backend.health?.status ?? backend.connectionState}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800/70 bg-[#0d1016] p-3">
              <p className="text-[11px] text-zinc-500">SQLite Database</p>
              <p className="mt-1 font-mono text-xs text-zinc-200">
                {backend.health?.database ?? "unavailable"}
                {backend.overview?.database_dialect
                  ? ` (${backend.overview.database_dialect})`
                  : ""}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800/70 bg-[#0d1016] p-3">
              <p className="text-[11px] text-zinc-500">Hindsight Memory</p>
              <p className="mt-1 font-mono text-xs text-zinc-200">
                {backend.health?.hindsight ?? "unavailable"}
                {backend.health?.hindsight_version
                  ? ` (v${backend.health.hindsight_version})`
                  : ""}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800/70 bg-[#0d1016] p-3">
              <p className="text-[11px] text-zinc-500">Environment</p>
              <p className="mt-1 font-mono text-xs text-zinc-200">
                {backend.health?.environment ?? "unknown"}
                {backend.health?.version ? ` · v${backend.health.version}` : ""}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-800/70 bg-[#0d1016] p-3">
              <p className="text-[11px] text-zinc-500">Last Checked</p>
              <p className="mt-1 font-mono text-xs text-zinc-200">
                {backend.lastCheckedAt
                  ? new Date(backend.lastCheckedAt).toLocaleTimeString()
                  : "Never"}
                {backend.latencyMs !== null ? ` (${backend.latencyMs} ms)` : ""}
              </p>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
