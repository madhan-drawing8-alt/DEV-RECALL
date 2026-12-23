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
import type { GitHubStatusResponse } from "../types/api";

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

export function SettingsPage({ backend }: SettingsPageProps) {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const [, setGithubStatus] = useState<GitHubStatusResponse | null>(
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your account, password security, and GitHub OAuth connection."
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

      <section className="flex flex-col gap-3 rounded-lg border border-zinc-800/70 bg-[#0d1016] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-medium text-zinc-100">
            System &amp; Integration Status
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            View live Backend API, SQLite, Hindsight Cloud, AI provider, and
            repository indexing diagnostics.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Link
            to="/integrations"
            className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
          >
            Open Integrations
          </Link>
          <Link
            to="/about"
            className="text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-200"
          >
            About
          </Link>
        </div>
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
