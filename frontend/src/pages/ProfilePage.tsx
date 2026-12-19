import { useEffect, useState, type FormEvent } from "react";
import {
  Calendar,
  CheckCircle2,
  GitBranch,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { UserAvatar } from "../components/ui/UserAvatar";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { fetchGitHubStatus } from "../services/api";
import type { GitHubStatusResponse } from "../types/api";

function isTokenExpired(expiresAt: string | null): boolean {
  if (!expiresAt) {
    return false;
  }
  const ms = new Date(expiresAt).getTime();
  return !Number.isNaN(ms) && ms <= Date.now();
}

function validateDisplayName(value: string): string | null {
  const cleaned = value.trim();
  if (cleaned.length < 2) {
    return "Display name must be at least 2 characters long.";
  }
  if (cleaned.length > 100) {
    return "Display name must be 100 characters or fewer.";
  }
  for (let i = 0; i < cleaned.length; i += 1) {
    if (cleaned.charCodeAt(i) < 32) {
      return "Display name contains invalid control characters.";
    }
  }
  return null;
}

export function ProfilePage() {
  const { user, updateUserProfile } = useAuth();
  const { showToast } = useToast();

  const [displayName, setDisplayName] = useState(user?.full_name ?? "");
  const [formError, setFormError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [githubStatus, setGithubStatus] = useState<GitHubStatusResponse | null>(
    null,
  );
  const [isLoadingGithub, setIsLoadingGithub] = useState(true);
  const [githubError, setGithubError] = useState(false);

  useEffect(() => {
    setDisplayName(user?.full_name ?? "");
  }, [user?.full_name]);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingGithub(true);
    setGithubError(false);

    fetchGitHubStatus(controller.signal)
      .then((status) => {
        if (!controller.signal.aborted) {
          setGithubStatus(status);
        }
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== "AbortError") {
          setGithubError(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingGithub(false);
        }
      });

    return () => controller.abort();
  }, []);

  if (!user) {
    return null;
  }

  const normalizedOriginal = (user.full_name ?? "").trim();
  const normalizedDraft = displayName.trim();
  const isDirty = normalizedDraft !== normalizedOriginal;

  const handleSaveDisplayName = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setSaveSuccess(null);

    const validationError = validateDisplayName(displayName);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setIsSaving(true);
    try {
      const updated = await updateUserProfile({
        full_name: normalizedDraft,
      });
      setDisplayName(updated.full_name ?? normalizedDraft);
      const msg = "Display name updated.";
      setSaveSuccess(msg);
      showToast(msg, "success");
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Unable to update display name.";
      setFormError(msg);
      showToast(msg, "error");
    } finally {
      setIsSaving(false);
    }
  };

  const githubExpired =
    githubStatus?.connected && isTokenExpired(githubStatus.token_expires_at);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Developer Profile"
        description="View your active account identity, update your display name, and review security and GitHub connections."
        badge={
          <StatusBadge variant={user.is_active ? "success" : "warning"}>
            {user.is_active ? "Active Account" : "Inactive"}
          </StatusBadge>
        }
      />

      {/* Account Identity Overview */}
      <section
        aria-label="Account Identity"
        className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <UserAvatar
              fullName={user.full_name}
              username={user.username}
              size="lg"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-semibold text-zinc-100">
                  {user.full_name || user.username}
                </h2>
                <StatusBadge variant="info">{user.role}</StatusBadge>
              </div>
              <p className="truncate text-xs text-zinc-400">{user.email}</p>
              <p className="font-mono text-[11px] text-zinc-500">
                @{user.username}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2 text-xs text-zinc-400">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span>
              Joined{" "}
              <span className="font-medium text-zinc-200">
                {new Date(user.created_at).toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </span>
            </span>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Edit Display Name */}
        <section
          aria-label="Edit Display Name"
          className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6"
        >
          <div className="flex items-center gap-2.5 border-b border-zinc-800/80 pb-4">
            <UserIcon className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Display Name
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Shown in your workspace header, navigation, and account views.
              </p>
            </div>
          </div>

          <form
            onSubmit={(event) => void handleSaveDisplayName(event)}
            className="mt-5 space-y-4"
          >
            {formError ? (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {formError}
              </div>
            ) : null}

            {saveSuccess ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-100"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{saveSuccess}</span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="profile-display-name"
                className="block text-xs font-medium text-zinc-300"
              >
                Display Name
              </label>
              <input
                id="profile-display-name"
                type="text"
                maxLength={100}
                value={displayName}
                onChange={(event) => {
                  setDisplayName(event.target.value);
                  setFormError(null);
                  setSaveSuccess(null);
                }}
                placeholder="Enter your display name (2–100 characters)"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
              <p className="text-[11px] text-zinc-500">
                Username (<span className="font-mono">@{user.username}</span>)
                remains fixed for account isolation.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              {isDirty ? (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    setDisplayName(user.full_name ?? "");
                    setFormError(null);
                    setSaveSuccess(null);
                  }}
                  className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Revert
                </button>
              ) : null}
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSaving ? "Saving..." : "Save Display Name"}
              </button>
            </div>
          </form>
        </section>

        {/* Email Management (Read-Only Until Verified Delivery Exists) */}
        <section
          aria-label="Email Address"
          className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-4">
            <div className="flex items-center gap-2.5">
              <Mail className="h-4 w-4 text-zinc-400" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Email Address
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Registered primary address used for sign-in and recovery.
                </p>
              </div>
            </div>
            <StatusBadge variant="neutral">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Read-Only
            </StatusBadge>
          </div>

          <div className="mt-5 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="profile-email-readonly"
                className="block text-xs font-medium text-zinc-300"
              >
                Current Email Address
              </label>
              <input
                id="profile-email-readonly"
                type="email"
                readOnly
                disabled
                value={user.email}
                className="w-full cursor-not-allowed rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2 font-mono text-xs text-zinc-300"
              />
            </div>

            <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs text-amber-100/90">
              <p className="font-semibold text-amber-200">
                Email changes are currently unavailable
              </p>
              <p className="mt-1 leading-relaxed text-amber-100/80">
                Changing an account&apos;s email address requires verified
                ownership of the new address via transactional email delivery,
                which is not yet enabled on this server.
              </p>
            </div>
          </div>
        </section>

        {/* Security & Password Shortcut */}
        <section
          aria-label="Password and Session Security"
          className="flex flex-col justify-between rounded-xl border border-zinc-800/80 bg-[#10131a] p-6"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-4">
              <div className="flex items-center gap-2.5">
                <KeyRound
                  className="h-4 w-4 text-emerald-400"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-semibold text-zinc-100">
                  Security &amp; Password
                </h2>
              </div>
              <StatusBadge variant="success">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                PBKDF2-SHA256
              </StatusBadge>
            </div>

            <p className="text-xs leading-relaxed text-zinc-400">
              Update your account password or revoke other active login
              sessions in Account Settings. Passwords, JWT tokens, and OAuth
              secrets are never displayed.
            </p>
          </div>

          <div className="mt-5 pt-2">
            <Link
              to="/settings#security"
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
            >
              <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
              Change Password in Settings →
            </Link>
          </div>
        </section>

        {/* GitHub Connection Summary */}
        <section
          aria-label="GitHub Connection Summary"
          className="flex flex-col justify-between rounded-xl border border-zinc-800/80 bg-[#10131a] p-6"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-4">
              <div className="flex items-center gap-2.5">
                <GitBranch
                  className="h-4 w-4 text-sky-400"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-semibold text-zinc-100">
                  GitHub Integration
                </h2>
              </div>
              {isLoadingGithub ? (
                <StatusBadge variant="neutral">Checking...</StatusBadge>
              ) : githubError || !githubStatus ? (
                <StatusBadge variant="error">Unavailable</StatusBadge>
              ) : !githubStatus.enabled || !githubStatus.configured ? (
                <StatusBadge variant="neutral">Not Configured</StatusBadge>
              ) : githubExpired ? (
                <StatusBadge variant="warning">Session Expired</StatusBadge>
              ) : githubStatus.connected ? (
                <StatusBadge variant="success">Connected</StatusBadge>
              ) : (
                <StatusBadge variant="neutral">Disconnected</StatusBadge>
              )}
            </div>

            {isLoadingGithub ? (
              <p className="text-xs text-zinc-400">
                Checking GitHub connection summary...
              </p>
            ) : githubError || !githubStatus ? (
              <p className="text-xs text-rose-200">
                Unable to load GitHub status right now.
              </p>
            ) : !githubStatus.enabled ? (
              <p className="text-xs text-zinc-400">
                GitHub App integration is disabled on the backend.
              </p>
            ) : !githubStatus.configured ? (
              <p className="text-xs text-zinc-400">
                GitHub App credentials are not configured on the backend.
              </p>
            ) : githubStatus.connected ? (
              <div className="space-y-1.5 text-xs text-zinc-300">
                <p>
                  Account:{" "}
                  <span className="font-mono font-medium text-zinc-100">
                    @{githubStatus.github_login || "GitHub user"}
                  </span>{" "}
                  (read-only)
                </p>
                <p className="text-zinc-400">
                  {githubStatus.installation_count} installation
                  {githubStatus.installation_count === 1 ? "" : "s"} ·{" "}
                  {githubStatus.linked_repository_count} linked repositor
                  {githubStatus.linked_repository_count === 1 ? "y" : "ies"}
                </p>
                {githubExpired ? (
                  <p className="text-amber-300">
                    OAuth session expired. Reconnect in Settings to resume live
                    GitHub repository browsing.
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-zinc-400">
                No GitHub account connected yet. Connect your read-only GitHub
                App account in Settings to link repositories.
              </p>
            )}
          </div>

          <div className="mt-5 pt-2">
            <Link
              to="/settings#github"
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
            >
              <GitBranch className="h-3.5 w-3.5 text-sky-400" />
              Manage GitHub in Settings →
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
