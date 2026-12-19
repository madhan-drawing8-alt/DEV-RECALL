import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Link2Off,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  User as UserIcon,
  X,
} from "lucide-react";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { StatusBadge } from "../ui/StatusBadge";
import { useToast } from "../../contexts/ToastContext";
import {
  ApiClientError,
  disconnectGitHub,
  fetchGitHubConnectUrl,
  fetchGitHubInstallations,
  fetchGitHubStatus,
} from "../../services/api";
import type {
  GitHubInstallation,
  GitHubStatusResponse,
} from "../../types/api";

export interface GitHubOAuthBanner {
  kind: "success" | "cancelled" | "error";
  message: string;
}

interface GitHubConnectionCardProps {
  oauthBanner?: GitHubOAuthBanner | null;
  onDismissBanner?: () => void;
  onStatusChange?: (status: GitHubStatusResponse | null) => void;
  refreshTrigger?: number;
}

function formatDateTime(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso;
  }
  return parsed.toLocaleString();
}

function isTokenExpired(expiresAt: string | null): boolean {
  if (!expiresAt) {
    return false;
  }
  const ms = new Date(expiresAt).getTime();
  return !Number.isNaN(ms) && ms <= Date.now();
}

function isGitHubReauthError(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) {
    return false;
  }
  return (
    error.code === "github_token_unauthorized" ||
    error.code === "github_token_corrupted" ||
    error.status === 424
  );
}

export function GitHubConnectionCard({
  oauthBanner = null,
  onDismissBanner,
  onStatusChange,
  refreshTrigger = 0,
}: GitHubConnectionCardProps) {
  const { showToast } = useToast();

  const [statusData, setStatusData] = useState<GitHubStatusResponse | null>(
    null,
  );
  const [installations, setInstallations] = useState<GitHubInstallation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reauthRequiredMessage, setReauthRequiredMessage] = useState<
    string | null
  >(null);

  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshingInstallations, setIsRefreshingInstallations] =
    useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const loadGitHubState = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const st = await fetchGitHubStatus(signal);
        setStatusData(st);
        setAvatarFailed(false);
        onStatusChange?.(st);

        if (st.connected) {
          if (isTokenExpired(st.token_expires_at)) {
            setReauthRequiredMessage(
              "Your GitHub OAuth authorization has expired. Reconnect GitHub to refresh repository access.",
            );
          } else {
            setReauthRequiredMessage(null);
          }
          const instResp = await fetchGitHubInstallations(false, signal);
          setInstallations(instResp.items);
        } else {
          setInstallations([]);
          setReauthRequiredMessage(null);
        }
      } catch (error) {
        if ((error as Error).name === "AbortError") {
          return;
        }
        setStatusData(null);
        onStatusChange?.(null);
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load GitHub integration status.",
        );
      } finally {
        setIsLoading(false);
      }
    },
    [onStatusChange],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadGitHubState(controller.signal);
    return () => controller.abort();
  }, [loadGitHubState, refreshTrigger]);

  const handleConnect = async () => {
    setIsConnecting(true);
    setErrorMessage(null);
    try {
      const resp = await fetchGitHubConnectUrl();
      window.location.assign(resp.authorize_url);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Failed to generate GitHub authorization URL.";
      setErrorMessage(msg);
      showToast(msg, "error");
      setIsConnecting(false);
    }
  };

  const handleRefreshInstallations = async () => {
    setIsRefreshingInstallations(true);
    setErrorMessage(null);
    try {
      const instResp = await fetchGitHubInstallations(true);
      setInstallations(instResp.items);
      setReauthRequiredMessage(null);
      const updatedStatus = await fetchGitHubStatus();
      setStatusData(updatedStatus);
      onStatusChange?.(updatedStatus);
      showToast(
        `Synced ${instResp.total} GitHub App ${instResp.total === 1 ? "installation" : "installations"}.`,
        "success",
      );
    } catch (error) {
      if (isGitHubReauthError(error)) {
        const msg =
          error instanceof Error
            ? error.message
            : "GitHub authorization expired or was revoked. Reconnect GitHub.";
        setReauthRequiredMessage(msg);
        showToast(msg, "error");
      } else {
        const msg =
          error instanceof Error
            ? error.message
            : "Failed to refresh GitHub installations.";
        setErrorMessage(msg);
        showToast(msg, "error");
      }
    } finally {
      setIsRefreshingInstallations(false);
    }
  };

  const handleDisconnect = async () => {
    setIsDisconnecting(true);
    try {
      const res = await disconnectGitHub();
      setDisconnectOpen(false);
      setReauthRequiredMessage(null);
      showToast(
        `Disconnected GitHub (${res.removed_installations} installation(s), ${res.removed_repository_links} repo link(s) removed).`,
        "success",
      );
      await loadGitHubState();
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to disconnect GitHub.",
        "error",
      );
    } finally {
      setIsDisconnecting(false);
    }
  };

  const manageInstallationsUrl = statusData?.app_slug
    ? `https://github.com/apps/${encodeURIComponent(statusData.app_slug)}/installations/new`
    : "https://github.com/settings/installations";

  const statusBadge = (() => {
    if (isLoading && !statusData) {
      return <StatusBadge variant="neutral">Checking...</StatusBadge>;
    }
    if (!statusData) {
      return <StatusBadge variant="error">Status Unavailable</StatusBadge>;
    }
    if (statusData.status === "disabled") {
      return <StatusBadge variant="neutral">Disabled</StatusBadge>;
    }
    if (statusData.status === "unconfigured") {
      return <StatusBadge variant="warning">Not Configured</StatusBadge>;
    }
    if (reauthRequiredMessage) {
      return <StatusBadge variant="warning">Reconnect Required</StatusBadge>;
    }
    if (statusData.connected) {
      return <StatusBadge variant="success">Connected (Read-Only)</StatusBadge>;
    }
    return <StatusBadge variant="neutral">Disconnected</StatusBadge>;
  })();

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
      <div className="flex flex-col gap-3 border-b border-zinc-800/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <GitBranch className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              GitHub App Connection
            </h2>
            {statusBadge}
          </div>
          <p className="text-xs text-zinc-400">
            Connect your GitHub account with read-only App permissions.
            DEVRECALL can inspect repositories and pull requests, and cannot
            modify files, branches, or PRs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadGitHubState()}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 sm:self-auto"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
          />
          Refresh Status
        </button>
      </div>

      {oauthBanner ? (
        <div
          role="status"
          className={`mt-4 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            oauthBanner.kind === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              : oauthBanner.kind === "cancelled"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {oauthBanner.kind === "success" ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{oauthBanner.message}</span>
          </div>
          {onDismissBanner ? (
            <button
              type="button"
              onClick={onDismissBanner}
              className="rounded p-0.5 opacity-75 hover:opacity-100"
              aria-label="Dismiss GitHub OAuth status message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ) : null}

      {isLoading && !statusData ? (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4 text-xs text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
          Checking GitHub integration status...
        </div>
      ) : errorMessage && !statusData ? (
        <div
          role="alert"
          className="mt-4 flex flex-col gap-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadGitHubState()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 font-medium text-rose-100 hover:bg-rose-500/25"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      ) : statusData?.status === "disabled" ? (
        <div className="mt-4 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-4 text-xs text-zinc-300">
          <p className="font-medium text-zinc-100">
            GitHub Integration is Disabled
          </p>
          <p className="mt-1 text-zinc-400">
            Set{" "}
            <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[11px]">
              GITHUB_ENABLED=true
            </code>{" "}
            and configure GitHub App credentials in{" "}
            <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[11px]">
              backend/.env
            </code>{" "}
            to connect repositories.
          </p>
        </div>
      ) : statusData?.status === "unconfigured" ? (
        <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-100">
                GitHub App Not Configured
              </p>
              <p>
                Missing or invalid backend environment variables:{" "}
                <span className="font-mono">
                  {statusData.missing_config.join(", ") || "GitHub settings"}
                </span>
                . Credentials remain strictly on the backend.
              </p>
            </div>
          </div>
        </div>
      ) : statusData && !statusData.connected ? (
        <div className="mt-4 space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              {errorMessage}
            </div>
          ) : null}

          <div className="flex flex-col gap-4 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-medium text-zinc-100">
                No GitHub account connected
              </p>
              <p className="text-xs text-zinc-400">
                Authorize via GitHub OAuth to grant read-only repository
                discovery. OAuth tokens are encrypted at rest on the backend and
                never sent to the browser.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {statusData.app_slug ? (
                <a
                  href={manageInstallationsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Install App
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={isConnecting}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                {isConnecting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <GitBranch className="h-3.5 w-3.5" />
                )}
                {isConnecting ? "Redirecting to GitHub..." : "Connect GitHub"}
              </button>
            </div>
          </div>
        </div>
      ) : statusData && statusData.connected ? (
        <div className="mt-4 space-y-4">
          {reauthRequiredMessage ? (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-100">
                    GitHub Reconnection Required
                  </p>
                  <p>{reauthRequiredMessage}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={isConnecting}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-1.5 font-medium text-amber-100 ring-1 ring-amber-400/40 hover:bg-amber-500/30 disabled:opacity-60"
              >
                {isConnecting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Reconnect GitHub
              </button>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              {errorMessage}
            </div>
          ) : null}

          {/* Connected Identity Summary */}
          <div className="flex flex-col gap-4 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3.5">
              {statusData.github_avatar_url && !avatarFailed ? (
                <img
                  src={statusData.github_avatar_url}
                  alt={`${statusData.github_login ?? "GitHub"} avatar`}
                  onError={() => setAvatarFailed(true)}
                  className="h-11 w-11 rounded-full border border-zinc-700 object-cover"
                />
              ) : (
                <div className="flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-zinc-400">
                  <UserIcon className="h-5 w-5" />
                </div>
              )}

              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-zinc-100">
                    @{statusData.github_login}
                  </span>
                  <StatusBadge
                    variant="success"
                    title="DEVRECALL can inspect repositories and pull requests, and cannot modify code or PRs."
                  >
                    <ShieldCheck className="h-3 w-3" />
                    Read-Only Access
                  </StatusBadge>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                  <span>GitHub ID: {statusData.github_user_id}</span>
                  <span>·</span>
                  <span>
                    {statusData.installation_count}{" "}
                    {statusData.installation_count === 1
                      ? "installation"
                      : "installations"}
                  </span>
                  <span>·</span>
                  <span>
                    {statusData.linked_repository_count}{" "}
                    {statusData.linked_repository_count === 1
                      ? "linked project"
                      : "linked projects"}
                  </span>
                  {statusData.token_expires_at ? (
                    <>
                      <span>·</span>
                      <span>
                        OAuth token expires{" "}
                        {formatDateTime(statusData.token_expires_at)}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRefreshInstallations()}
                disabled={isRefreshingInstallations}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isRefreshingInstallations ? "animate-spin" : ""}`}
                />
                {isRefreshingInstallations
                  ? "Refreshing..."
                  : "Refresh Installations"}
              </button>

              <a
                href={manageInstallationsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Manage App Installations
              </a>

              <button
                type="button"
                onClick={() => setDisconnectOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                <Link2Off className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </div>
          </div>

          {/* Verified Installations */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-300">
              <span>Verified GitHub App Installations ({installations.length})</span>
            </div>

            {installations.length === 0 ? (
              <div className="flex flex-col gap-3 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 p-4 text-xs text-zinc-400 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  Your GitHub account is connected, but no App installations
                  were found. Install the GitHub App on your repositories and
                  click Refresh Installations.
                </span>
                <a
                  href={manageInstallationsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Install on Repositories
                </a>
              </div>
            ) : (
              <div className="space-y-2">
                {installations.map((inst) => (
                  <div
                    key={inst.id}
                    className="flex flex-col gap-3 rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <FolderGit2 className="h-3.5 w-3.5 text-indigo-400" />
                        <span className="font-mono text-xs font-semibold text-zinc-100">
                          {inst.account_login}
                        </span>
                        <StatusBadge variant="neutral">
                          {inst.account_type}
                        </StatusBadge>
                        {inst.read_only_verified ? (
                          <StatusBadge variant="success">
                            Read-Only Verified
                          </StatusBadge>
                        ) : (
                          <StatusBadge variant="warning">
                            Non-Read-Only Scopes Detected
                          </StatusBadge>
                        )}
                        {inst.suspended_at ? (
                          <StatusBadge variant="error">Suspended</StatusBadge>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                        <span className="font-mono">
                          Installation #{inst.installation_id}
                        </span>
                        <span>·</span>
                        <span>
                          Selection:{" "}
                          {inst.repository_selection === "all"
                            ? "All repositories"
                            : "Selected repositories"}
                        </span>
                        <span>·</span>
                        <span>
                          Synced {formatDateTime(inst.last_synced_at)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(inst.permissions).map(([scope, level]) => (
                        <span
                          key={scope}
                          className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                        >
                          {scope}: {level}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={disconnectOpen}
        title="Disconnect GitHub account?"
        description="This removes stored encrypted GitHub OAuth credentials, verified installations, and project repository links from DEVRECALL. Your DEVRECALL projects, engineering experiences, and Hindsight memories remain intact."
        confirmLabel="Disconnect GitHub"
        isSubmitting={isDisconnecting}
        onConfirm={() => void handleDisconnect()}
        onCancel={() => setDisconnectOpen(false)}
      />
    </section>
  );
}
