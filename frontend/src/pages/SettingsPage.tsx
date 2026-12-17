import { useEffect, useState } from "react";
import { LogOut, Settings as SettingsIcon, User as UserIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { PageHeader } from "../components/ui/PageHeader";
import { PlaceholderPanel } from "../components/ui/PlaceholderPanel";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import type { BackendHealthState } from "../hooks/useBackendHealth";
import { API_BASE_URL, fetchAgentStatus } from "../services/api";
import type { AgentStatusResponse } from "../types/api";

interface SettingsPageProps {
  backend: BackendHealthState;
}

function formatHindsightStatus(backend: BackendHealthState): string {
  if (backend.connectionState === "offline") {
    return "Backend Offline (Status Unknown)";
  }
  if (!backend.health) {
    return "Checking...";
  }

  switch (backend.health.hindsight) {
    case "connected":
      return backend.health.hindsight_version
        ? `Connected (Server v${backend.health.hindsight_version})`
        : "Connected";
    case "disabled":
      return "Disabled (SQLite-only mode)";
    case "degraded":
      return "Degraded (Partial connectivity — SQLite active)";
    case "unreachable":
      return "Unreachable (Outage — SQLite active)";
  }
}

function formatLlmStatus(
  backend: BackendHealthState,
  agentStatus: AgentStatusResponse | null,
  isLoading: boolean,
  hasError: boolean,
): string {
  if (backend.connectionState === "offline") {
    return "Backend Offline (Status Unknown)";
  }
  if (isLoading && !agentStatus) {
    return "Checking...";
  }
  if (hasError || !agentStatus) {
    return "Status Unavailable";
  }

  switch (agentStatus.llm_status) {
    case "ready":
      return `Ready (${agentStatus.llm_provider} · ${agentStatus.llm_model})`;
    case "unconfigured":
      return `Unconfigured (Missing: ${
        agentStatus.missing_config.join(", ") || "LLM_API_KEY"
      })`;
    case "disabled":
      return "Disabled (Set LLM_ENABLED=true in backend/.env)";
  }
}

export function SettingsPage({ backend }: SettingsPageProps) {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [agentStatus, setAgentStatus] = useState<AgentStatusResponse | null>(
    null,
  );
  const [isLoadingAgentStatus, setIsLoadingAgentStatus] = useState(true);
  const [agentStatusError, setAgentStatusError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingAgentStatus(true);
    setAgentStatusError(false);

    fetchAgentStatus(controller.signal)
      .then((resp) => {
        setAgentStatus(resp);
      })
      .catch((error: unknown) => {
        if ((error as Error).name === "AbortError") {
          return;
        }
        setAgentStatusError(true);
      })
      .finally(() => {
        setIsLoadingAgentStatus(false);
      });

    return () => controller.abort();
  }, [backend.lastCheckedAt]);

  const handleLogout = async () => {
    await logout();
    showToast("Signed out.", "success");
    navigate("/login", { replace: true });
  };

  const runtimeConfig = [
    { label: "Interface Theme", value: "Dark (Default)" },
    { label: "Backend API Base URL", value: API_BASE_URL },
    { label: "Authentication", value: "Enabled (Bearer JWT + SQLite Sessions)" },
    { label: "Hindsight Memory", value: formatHindsightStatus(backend) },
    {
      label: "LLM Provider (AI Agent)",
      value: formatLlmStatus(
        backend,
        agentStatus,
        isLoadingAgentStatus,
        agentStatusError,
      ),
    },
    { label: "GitHub Repository Indexing", value: "Not Configured (Later Phase)" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Authenticated account details, live backend, Hindsight, and LLM runtime status, and upcoming integration scope."
        badge={<StatusBadge variant="info">Phase 4 Active</StatusBadge>}
      />

      {user ? (
        <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
          <div className="flex flex-col gap-4 border-b border-zinc-800/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <UserIcon className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Authenticated Developer Account
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 self-start rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 sm:self-auto"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>

          <dl className="mt-4 divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/70 bg-zinc-950/60">
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-xs font-medium text-zinc-400">Full Name</dt>
              <dd className="text-xs text-zinc-200">{user.full_name || "—"}</dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-xs font-medium text-zinc-400">Username</dt>
              <dd className="font-mono text-xs text-zinc-200">
                @{user.username}
              </dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-xs font-medium text-zinc-400">Email</dt>
              <dd className="font-mono text-xs text-zinc-200">{user.email}</dd>
            </div>
            <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-xs font-medium text-zinc-400">Role</dt>
              <dd className="font-mono text-xs text-zinc-200">{user.role}</dd>
            </div>
          </dl>
        </section>
      ) : null}

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
        <h2 className="text-sm font-semibold text-zinc-100">
          Client Runtime Configuration
        </h2>
        <p className="mt-1 text-xs text-zinc-400">
          Public frontend configuration and live backend runtime readiness.
          Authentication secrets, Hindsight keys, and LLM API keys remain
          strictly on the backend.
        </p>

        <dl className="mt-4 divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/70 bg-zinc-950/60">
          {runtimeConfig.map((row) => (
            <div
              key={row.label}
              className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <dt className="text-xs font-medium text-zinc-400">{row.label}</dt>
              <dd className="break-all font-mono text-xs text-zinc-200">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <PlaceholderPanel
        icon={SettingsIcon}
        title="External Integrations Pending Later Phases"
        phaseLabel="Coming Later"
        description="Automated GitHub repository indexing and multi-member team workspaces are deferred to later phases. Hindsight Cloud memory and the AI Engineering Agent LLM provider are active and managed solely in backend environment configuration."
        plannedCapabilities={[
          "GitHub App / repository indexing & PR provenance",
          "Team workspace sharing and cross-member permissions",
        ]}
      />
    </div>
  );
}
