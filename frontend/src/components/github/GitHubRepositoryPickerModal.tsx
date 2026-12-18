import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  GitBranch,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Unlock,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  ApiClientError,
  fetchGitHubInstallations,
  fetchGitHubRepositories,
  fetchGitHubStatus,
} from "../../services/api";
import type {
  GitHubInstallation,
  GitHubRepositoryItem,
  GitHubStatusResponse,
} from "../../types/api";
import { StatusBadge } from "../ui/StatusBadge";

const PAGE_SIZE = 10;

interface GitHubRepositoryPickerModalProps {
  open: boolean;
  projectName: string;
  linkedRepoId?: number | null;
  onSelect: (repo: GitHubRepositoryItem) => Promise<void>;
  onClose: () => void;
}

function isTokenReconnectError(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) {
    return false;
  }
  return (
    error.status === 424 ||
    error.code === "github_token_unauthorized" ||
    error.code === "github_token_corrupted"
  );
}

export function GitHubRepositoryPickerModal({
  open,
  projectName,
  linkedRepoId = null,
  onSelect,
  onClose,
}: GitHubRepositoryPickerModalProps) {
  const [status, setStatus] = useState<GitHubStatusResponse | null>(null);
  const [installations, setInstallations] = useState<GitHubInstallation[]>([]);
  const [selectedInstallationId, setSelectedInstallationId] = useState<
    number | ""
  >("");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);

  const [repositories, setRepositories] = useState<GitHubRepositoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [isLoadingRepos, setIsLoadingRepos] = useState(false);
  const [linkingRepoId, setLinkingRepoId] = useState<number | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadRepositories = useCallback(
    async (
      targetPage: number,
      queryText: string,
      instId: number | "",
    ) => {
      setIsLoadingRepos(true);
      setErrorMessage(null);
      try {
        const res = await fetchGitHubRepositories({
          installationId: instId === "" ? undefined : instId,
          q: queryText.trim() || undefined,
          page: targetPage,
          pageSize: PAGE_SIZE,
        });
        setRepositories(res.items);
        setTotal(res.total);
        setPage(res.page);
        setNeedsReconnect(false);
      } catch (error) {
        if (isTokenReconnectError(error)) {
          setNeedsReconnect(true);
        }
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Failed to load accessible GitHub repositories.",
        );
      } finally {
        setIsLoadingRepos(false);
      }
    },
    [],
  );

  const initializePicker = useCallback(async () => {
    setIsLoadingStatus(true);
    setErrorMessage(null);
    setNeedsReconnect(false);
    try {
      const ghStatus = await fetchGitHubStatus();
      setStatus(ghStatus);

      if (ghStatus.status !== "ready" || !ghStatus.connected) {
        setRepositories([]);
        setTotal(0);
        setInstallations([]);
        return;
      }

      if (
        ghStatus.token_expires_at &&
        new Date(ghStatus.token_expires_at).getTime() <= Date.now()
      ) {
        setNeedsReconnect(true);
        return;
      }

      const instRes = await fetchGitHubInstallations(false);
      setInstallations(instRes.items);
      await loadRepositories(1, "", "");
    } catch (error) {
      if (isTokenReconnectError(error)) {
        setNeedsReconnect(true);
      }
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to check GitHub connection status.",
      );
    } finally {
      setIsLoadingStatus(false);
    }
  }, [loadRepositories]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setSearchInput("");
    setAppliedQuery("");
    setSelectedInstallationId("");
    setPage(1);
    setLinkingRepoId(null);
    void initializePicker();
  }, [open, initializePicker]);

  if (!open) {
    return null;
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedQuery(searchInput);
    void loadRepositories(1, searchInput, selectedInstallationId);
  };

  const handleInstallationChange = (value: string) => {
    const parsed = value ? Number(value) : "";
    setSelectedInstallationId(parsed);
    void loadRepositories(1, appliedQuery, parsed);
  };

  const handlePageChange = (nextPage: number) => {
    void loadRepositories(nextPage, appliedQuery, selectedInstallationId);
  };

  const handleLinkRepo = async (repo: GitHubRepositoryItem) => {
    setLinkingRepoId(repo.github_repo_id);
    setErrorMessage(null);
    try {
      await onSelect(repo);
      onClose();
    } catch (error) {
      if (isTokenReconnectError(error)) {
        setNeedsReconnect(true);
      }
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to link GitHub repository.",
      );
    } finally {
      setLinkingRepoId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="github-picker-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-xl border border-zinc-800 bg-[#10131a] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 px-6 py-4">
          <div className="min-w-0">
            <h2
              id="github-picker-title"
              className="text-base font-semibold text-zinc-100"
            >
              Link GitHub Repository
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Select a read-only repository to attach to{" "}
              <span className="font-medium text-zinc-200">{projectName}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={linkingRepoId !== null}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
            aria-label="Close repository picker"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {isLoadingStatus ? (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-6 text-sm text-zinc-400">
              Checking GitHub connection and authorized installations...
            </div>
          ) : status?.status !== "ready" ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-200">
              <p className="font-medium">
                {status?.status === "disabled"
                  ? "GitHub integration is currently disabled."
                  : "GitHub App configuration is incomplete."}
              </p>
              <p className="mt-1 text-xs text-amber-200/80">
                Review GitHub App status on the Settings page before linking
                repositories.
              </p>
              <Link
                to="/settings"
                onClick={onClose}
                className="mt-3 inline-flex items-center rounded-lg border border-amber-400/30 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/25"
              >
                Open Settings
              </Link>
            </div>
          ) : !status.connected || needsReconnect ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <p className="font-medium">
                    {needsReconnect
                      ? "GitHub reconnection required"
                      : "GitHub account is not connected"}
                  </p>
                  <p className="mt-1 text-xs text-amber-200/80">
                    {needsReconnect
                      ? "Your GitHub authorization expired or was revoked. Reconnect your account in Settings without losing DEVRECALL data."
                      : "Connect your GitHub account in Settings to browse authorized installations and repositories."}
                  </p>
                  <Link
                    to="/settings"
                    onClick={onClose}
                    className="mt-3 inline-flex items-center rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    {needsReconnect ? "Reconnect in Settings" : "Connect GitHub in Settings"}
                  </Link>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <form
                  onSubmit={handleSearchSubmit}
                  className="flex flex-1 items-center gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Search repositories by name or owner..."
                      aria-label="Search GitHub repositories"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isLoadingRepos}
                    className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
                  >
                    Search
                  </button>
                </form>

                {installations.length > 1 ? (
                  <select
                    value={selectedInstallationId}
                    onChange={(e) => handleInstallationChange(e.target.value)}
                    aria-label="Filter by GitHub installation"
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">All Installations</option>
                    {installations.map((inst) => (
                      <option
                        key={inst.installation_id}
                        value={inst.installation_id}
                      >
                        @{inst.account_login} (#{inst.installation_id})
                      </option>
                    ))}
                  </select>
                ) : null}

                <button
                  type="button"
                  disabled={isLoadingRepos}
                  onClick={() =>
                    void loadRepositories(
                      page,
                      appliedQuery,
                      selectedInstallationId,
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isLoadingRepos ? "animate-spin" : ""}`}
                  />
                  Refresh
                </button>
              </div>

              {errorMessage ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
                >
                  {errorMessage}
                </div>
              ) : null}

              {isLoadingRepos ? (
                <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-6 text-sm text-zinc-400">
                  Loading authorized repositories...
                </div>
              ) : repositories.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 p-6 text-center">
                  <FolderGit2 className="mx-auto h-6 w-6 text-zinc-500" />
                  <p className="mt-2 text-sm font-medium text-zinc-200">
                    {appliedQuery
                      ? `No repositories matched "${appliedQuery}".`
                      : "No accessible repositories found."}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    {appliedQuery
                      ? "Clear your search filter or check another installation."
                      : "Grant the DEVRECALL GitHub App access to at least one repository in GitHub Settings."}
                  </p>
                  {appliedQuery ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput("");
                        setAppliedQuery("");
                        void loadRepositories(1, "", selectedInstallationId);
                      }}
                      className="mt-3 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      Clear Search
                    </button>
                  ) : (
                    <Link
                      to="/settings"
                      onClick={onClose}
                      className="mt-3 inline-flex items-center rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      Manage App in Settings
                    </Link>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {repositories.map((repo) => {
                    const isCurrentRepo =
                      linkedRepoId !== null &&
                      linkedRepoId === repo.github_repo_id;
                    const isLinking = linkingRepoId === repo.github_repo_id;
                    return (
                      <div
                        key={`${repo.installation_id}-${repo.github_repo_id}`}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-zinc-800/90 bg-zinc-950/70 p-4 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate font-mono text-sm font-medium text-zinc-100">
                              {repo.full_name}
                            </span>
                            <StatusBadge
                              variant={repo.is_private ? "warning" : "neutral"}
                            >
                              {repo.is_private ? (
                                <span className="inline-flex items-center gap-1">
                                  <Lock className="h-3 w-3" />
                                  Private
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  <Unlock className="h-3 w-3" />
                                  Public
                                </span>
                              )}
                            </StatusBadge>
                            {repo.default_branch ? (
                              <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                                <GitBranch className="h-3 w-3 text-zinc-500" />
                                {repo.default_branch}
                              </span>
                            ) : null}
                            {repo.language ? (
                              <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-400">
                                {repo.language}
                              </span>
                            ) : null}
                          </div>
                          {repo.description ? (
                            <p className="line-clamp-1 text-xs text-zinc-400">
                              {repo.description}
                            </p>
                          ) : null}
                          <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                            <span className="inline-flex items-center gap-1 text-emerald-400/90">
                              <ShieldCheck className="h-3 w-3" />
                              Read-Only
                            </span>
                            <span>Installation #{repo.installation_id}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={linkingRepoId !== null || isCurrentRepo}
                          onClick={() => void handleLinkRepo(repo)}
                          className="shrink-0 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isCurrentRepo
                            ? "Already Linked"
                            : isLinking
                              ? "Linking..."
                              : "Link Repository"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 px-6 py-3.5">
          <span className="text-xs text-zinc-400">
            {total} {total === 1 ? "repository" : "repositories"} accessible
          </span>

          {totalPages > 1 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || isLoadingRepos}
                onClick={() => handlePageChange(page - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <span className="text-xs text-zinc-400">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages || isLoadingRepos}
                onClick={() => handlePageChange(page + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            disabled={linkingRepoId !== null}
            className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
