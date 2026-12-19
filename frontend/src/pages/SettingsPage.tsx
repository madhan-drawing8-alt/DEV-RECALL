import { useEffect, useRef, useState } from "react";
import { LogOut, User as UserIcon } from "lucide-react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  GitHubConnectionCard,
  type GitHubOAuthBanner,
} from "../components/github/GitHubConnectionCard";
import { ChangePasswordCard } from "../components/settings/ChangePasswordCard";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import type { BackendHealthState } from "../hooks/useBackendHealth";
import { API_BASE_URL, fetchAgentStatus } from "../services/api";
import type { AgentStatusResponse, GitHubStatusResponse } from "../types/api";

interface SettingsPageProps {
  backend: BackendHealthState;
}

const GITHUB_CALLBACK_ERROR_MESSAGES: Record<string, string> = {
  oauth_state_expired:
    "GitHub authorization expired before completion. Please try connecting again.",
  oauth_state_replayed:
    "This GitHub authorization link was already used. Start a new connection.",
  oauth_state_user_mismatch:
    "GitHub OAuth state belongs to a different DEVRECALL user.",
  invalid_oauth_state:
    "Invalid GitHub OAuth state signature. Please retry connecting.",
  github_oauth_denied:
    "GitHub rejected the authorization request. Please try again.",
  github_oauth_rejected:
    "GitHub authorization failed. Please check your App settings and retry.",
  github_not_configured:
    "GitHub App integration is not configured on the backend.",
  missing_oauth_params:
    "GitHub OAuth callback was missing required authorization parameters.",
};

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
      return "Disabled (Local storage only)";
    case "degraded":
      return "Degraded (Partial connectivity — Local storage active)";
    case "unreachable":
      return "Unreachable (Outage — Local storage active)";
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

function formatGitHubRuntimeStatus(
  backend: BackendHealthState,
  githubStatus: GitHubStatusResponse | null,
): string {
  if (backend.connectionState === "offline") {
    return "Backend Offline (Status Unknown)";
  }
  if (!githubStatus) {
    return "Checking...";
  }
  if (githubStatus.status === "disabled") {
    return "Disabled (Set GITHUB_ENABLED=true in backend/.env)";
  }
  if (githubStatus.status === "unconfigured") {
    return `Unconfigured (Missing: ${
      githubStatus.missing_config.join(", ") || "GitHub App settings"
    })`;
  }
  if (githubStatus.connected && githubStatus.github_login) {
    return `Connected (@${githubStatus.github_login} · Read-Only Access)`;
  }
  return "Ready (Not Connected)";
}

export function SettingsPage({ backend }: SettingsPageProps) {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [agentStatus, setAgentStatus] = useState<AgentStatusResponse | null>(
    null,
  );
  const [isLoadingAgentStatus, setIsLoadingAgentStatus] = useState(true);
  const [agentStatusError, setAgentStatusError] = useState(false);

  const [githubStatus, setGithubStatus] = useState<GitHubStatusResponse | null>(
    null,
  );
  const [oauthBanner, setOauthBanner] = useState<GitHubOAuthBanner | null>(
    null,
  );
  const [githubRefreshTrigger, setGithubRefreshTrigger] = useState(0);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const handledCallbackRef = useRef<string | null>(null);

  useEffect(() => {
    const githubOutcome = searchParams.get("github");
    if (!githubOutcome) {
      return;
    }

    const rawQuery = searchParams.toString();
    if (handledCallbackRef.current === rawQuery) {
      return;
    }
    handledCallbackRef.current = rawQuery;

    if (githubOutcome === "connected") {
      const msg = "GitHub account connected successfully.";
      setOauthBanner({ kind: "success", message: msg });
      showToast(msg, "success");
      setGithubRefreshTrigger((n) => n + 1);
    } else if (githubOutcome === "cancelled") {
      const msg = "GitHub authorization was cancelled.";
      setOauthBanner({ kind: "cancelled", message: msg });
      showToast(msg, "error");
    } else {
      const errorCode = searchParams.get("code") ?? "";
      const msg =
        GITHUB_CALLBACK_ERROR_MESSAGES[errorCode] ??
        "GitHub authorization failed. Please try connecting again.";
      setOauthBanner({ kind: "error", message: msg });
      showToast(msg, "error");
    }

    navigate("/settings", { replace: true });
  }, [searchParams, navigate, showToast]);

  useEffect(() => {
    if (!location.hash) {
      return;
    }
    const targetId = location.hash.slice(1);
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [location.hash]);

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
    setIsLoggingOut(true);
    try {
      await logout();
      setLogoutConfirmOpen(false);
      showToast("Signed out of your workspace session.", "success");
      navigate("/login", { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
  };

  const runtimeConfig = [
    { label: "Interface Theme", value: "Dark (Default)" },
    { label: "Backend API Base URL", value: API_BASE_URL },
    { label: "Authentication", value: "Enabled (Session Tokens)" },
    { label: "Persistent Memory (Hindsight)", value: formatHindsightStatus(backend) },
    {
      label: "AI Provider (Engineering Agent)",
      value: formatLlmStatus(
        backend,
        agentStatus,
        isLoadingAgentStatus,
        agentStatusError,
      ),
    },
    {
      label: "GitHub Integration",
      value: formatGitHubRuntimeStatus(backend, githubStatus),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your developer account, password security, GitHub App connection, and live runtime diagnostics."
        badge={
          <StatusBadge
            variant={
              backend.connectionState === "connected" ? "success" : "neutral"
            }
          >
            {backend.connectionState === "connected"
              ? "Active Workspace"
              : "Workspace Settings"}
          </StatusBadge>
        }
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
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/profile"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <UserIcon className="h-3.5 w-3.5 text-indigo-400" />
                Edit Profile
              </Link>
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 self-start rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 sm:self-auto"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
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

      {user ? (
        <div id="security">
          <ChangePasswordCard />
        </div>
      ) : null}

      <div id="github">
        <GitHubConnectionCard
          oauthBanner={oauthBanner}
          onDismissBanner={() => setOauthBanner(null)}
          onStatusChange={setGithubStatus}
          refreshTrigger={githubRefreshTrigger}
        />
      </div>

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
        <h2 className="text-sm font-semibold text-zinc-100">
          Client Runtime Configuration
        </h2>
        <p className="mt-1 text-xs text-zinc-400">
          Public frontend configuration and live backend runtime readiness.
          Authentication secrets, Hindsight keys, LLM API keys, and GitHub App
          credentials remain strictly on the backend.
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

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Sign Out of DEVRECALL"
        description="Signing out revokes your current browser session token. You will need to sign back in to access your workspace."
        confirmLabel="Sign Out"
        submittingLabel="Signing out..."
        isSubmitting={isLoggingOut}
        onConfirm={() => void handleLogout()}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </div>
  );
}
