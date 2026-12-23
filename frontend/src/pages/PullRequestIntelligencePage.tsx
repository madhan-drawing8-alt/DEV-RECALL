import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileDiff,
  GitBranch,
  GitPullRequest,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CreatePRKnowledgeDraftModal } from "../components/pullRequests/CreatePRKnowledgeDraftModal";
import { PullRequestDiffTab } from "../components/pullRequests/PullRequestDiffTab";
import { PullRequestSummaryTab } from "../components/pullRequests/PullRequestSummaryTab";
import { CodePullRequestTabs } from "../components/projects/CodePullRequestTabs";
import { Breadcrumbs, type BreadcrumbSegment } from "../components/ui/Breadcrumbs";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import {
  analyzeProjectPullRequest,
  ApiClientError,
  fetchProject,
  fetchProjectPullRequestDetail,
  fetchProjectPullRequests,
} from "../services/api";
import type {
  Project,
  PullRequestAnalyzeResponse,
  PullRequestDetailResponse,
  PullRequestSummary,
  RecallBudget,
} from "../types/api";
import { recordRecentItem } from "../utils/recentHistory";

type ActivePRTab = "summary" | "diffs";

function classifyPRError(error: unknown): {
  kind: "permission" | "reconnect" | "rate_limit" | "unlinked" | "generic";
  message: string;
} {
  if (error instanceof ApiClientError) {
    if (error.code === "github_pr_permission_required") {
      return { kind: "permission", message: error.message };
    }
    if (
      error.status === 424 ||
      error.code === "github_token_unauthorized" ||
      error.code === "github_token_corrupted"
    ) {
      return { kind: "reconnect", message: error.message };
    }
    if (error.status === 429 || error.code === "github_rate_limited") {
      return { kind: "rate_limit", message: error.message };
    }
    if (error.code === "github_link_not_found") {
      return { kind: "unlinked", message: error.message };
    }
  }
  return {
    kind: "generic",
    message: error instanceof Error ? error.message : "Failed to load pull requests.",
  };
}

function getPRStatusBadge(pr: {
  state: string;
  draft: boolean;
  merged_at: string | null;
}): { variant: "success" | "info" | "neutral" | "warning"; label: string } {
  if (pr.merged_at) {
    return { variant: "info", label: "Merged" };
  }
  if (pr.draft) {
    return { variant: "warning", label: "Draft" };
  }
  if (pr.state === "open") {
    return { variant: "success", label: "Open" };
  }
  return { variant: "neutral", label: pr.state || "Closed" };
}

export function PullRequestIntelligencePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const { user } = useAuth();

  const urlStateParam = searchParams.get("state");
  const initialStateFilter: "open" | "closed" | "all" =
    urlStateParam === "closed" || urlStateParam === "all"
      ? urlStateParam
      : "open";
  const urlPrRaw = Number.parseInt(searchParams.get("pr") ?? "", 10);
  const urlPrNumber = Number.isFinite(urlPrRaw) && urlPrRaw > 0 ? urlPrRaw : null;

  const [project, setProject] = useState<Project | null>(null);
  const [stateFilter, setStateFilter] = useState<"open" | "closed" | "all">(
    initialStateFilter,
  );
  const [prSearch, setPrSearch] = useState("");
  const [pulls, setPulls] = useState<PullRequestSummary[]>([]);
  const [demoFixtureNotice, setDemoFixtureNotice] = useState<string | null>(null);
  const [selectedPrNumber, setSelectedPrNumber] = useState<number | null>(null);
  const [prDetail, setPrDetail] = useState<PullRequestDetailResponse | null>(
    null,
  );
  const [analysis, setAnalysis] = useState<PullRequestAnalyzeResponse | null>(
    null,
  );

  const [activeTab, setActiveTab] = useState<ActivePRTab>("summary");
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | null>(null);
  const [mobileListExpanded, setMobileListExpanded] = useState(true);

  const [recallBudget, setRecallBudget] = useState<RecallBudget>("low");
  const [allowPrivateDisclosure, setAllowPrivateDisclosure] = useState(false);

  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [draftModalOpen, setDraftModalOpen] = useState(false);
  const [createdDraftCandidateId, setCreatedDraftCandidateId] = useState<
    string | null
  >(null);
  const [pageError, setPageError] = useState<{
    kind: "permission" | "reconnect" | "rate_limit" | "unlinked" | "generic";
    message: string;
  } | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const filteredPulls = useMemo(() => {
    const query = prSearch.trim().toLowerCase();
    if (!query) {
      return pulls;
    }
    return pulls.filter(
      (pr) =>
        `#${pr.number}`.includes(query) ||
        pr.title.toLowerCase().includes(query) ||
        pr.author_login.toLowerCase().includes(query) ||
        pr.head_ref.toLowerCase().includes(query) ||
        pr.base_ref.toLowerCase().includes(query),
    );
  }, [prSearch, pulls]);

  const loadPulls = useCallback(
    async (pid: string, filter: "open" | "closed" | "all") => {
      setPageError(null);
      try {
        const res = await fetchProjectPullRequests(pid, {
          state: filter,
          page: 1,
          pageSize: 20,
        });
        setPulls(res.items);
        setDemoFixtureNotice(
          res.is_demo_fixture
            ? res.fixture_notice ||
                "Synthetic Local Demo PR Fixture — Not fetched from the live GitHub API."
            : null,
        );
      } catch (error) {
        setPulls([]);
        setDemoFixtureNotice(null);
        setPageError(classifyPRError(error));
      }
    },
    [],
  );

  const initialize = useCallback(async () => {
    if (!projectId) {
      return;
    }
    setIsLoadingPage(true);
    setPageError(null);
    setDetailError(null);
    setPrDetail(null);
    setAnalysis(null);
    setAnalysisError(null);
    setSelectedPrNumber(null);
    setSelectedDiffFile(null);
    setActiveTab("summary");
    setMobileListExpanded(true);
    try {
      const proj = await fetchProject(projectId);
      setProject(proj);
      if (!proj.github_link) {
        setPageError({
          kind: "unlinked",
          message: "No GitHub repository is linked to this project yet.",
        });
        return;
      }
      await loadPulls(projectId, stateFilter);
    } catch (error) {
      setPageError(classifyPRError(error));
    } finally {
      setIsLoadingPage(false);
    }
  }, [projectId, stateFilter, loadPulls]);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  const handleStateFilterChange = (nextState: "open" | "closed" | "all") => {
    setStateFilter(nextState);
    const next = new URLSearchParams(searchParams);
    next.set("state", nextState);
    next.delete("pr");
    setSearchParams(next, { replace: true });
  };

  const handleSelectPR = useCallback(
    async (prNumber: number, updateUrl = true) => {
      if (!projectId) {
        return;
      }
      setSelectedPrNumber(prNumber);
      setIsLoadingDetail(true);
      setDetailError(null);
      setAnalysis(null);
      setAnalysisError(null);
      setCreatedDraftCandidateId(null);
      setActiveTab("summary");
      setMobileListExpanded(false);
      if (updateUrl) {
        const next = new URLSearchParams(searchParams);
        next.set("pr", String(prNumber));
        next.set("state", stateFilter);
        setSearchParams(next, { replace: true });
      }
      try {
        const detail = await fetchProjectPullRequestDetail(projectId, prNumber);
        setPrDetail(detail);
        setSelectedDiffFile(detail.changed_files[0]?.filename ?? null);
      } catch (error) {
        const msg =
          error instanceof Error
            ? error.message
            : "Failed to load pull request details.";
        setPrDetail(null);
        setDetailError(msg);
        showToast(msg, "error");
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [projectId, searchParams, setSearchParams, showToast, stateFilter],
  );

  useEffect(() => {
    if (
      !isLoadingPage &&
      project?.github_link &&
      !pageError &&
      urlPrNumber !== null &&
      selectedPrNumber !== urlPrNumber
    ) {
      void handleSelectPR(urlPrNumber, false);
    }
  }, [
    handleSelectPR,
    isLoadingPage,
    pageError,
    project,
    selectedPrNumber,
    urlPrNumber,
  ]);

  useEffect(() => {
    if (!prDetail || !project || !user?.id) {
      return;
    }
    const stateParam = prDetail.state === "closed" ? "closed" : "open";
    recordRecentItem(user.id, {
      id: `pr:${project.id}:${prDetail.number}`,
      type: "pull_request",
      title: `PR #${prDetail.number} · ${prDetail.title}`,
      subtitle: project.github_link?.full_name || project.name,
      breadcrumb: `${project.name} → Pull Requests → PR #${prDetail.number}`,
      href: `/projects/${project.id}/pull-requests?pr=${prDetail.number}&state=${stateParam}`,
    });
  }, [prDetail, project, user?.id]);

  const handleAnalyzePR = async () => {
    if (!projectId || selectedPrNumber === null) {
      return;
    }
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      const res = await analyzeProjectPullRequest(projectId, selectedPrNumber, {
        recall_budget: recallBudget,
        allow_private_code_llm_disclosure: allowPrivateDisclosure,
      });
      setAnalysis(res);
      showToast(`PR #${selectedPrNumber} analysis ready.`, "success");
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Pull request analysis failed.";
      setAnalysisError(msg);
      showToast(msg, "error");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleInspectFileInDiff = (filename: string) => {
    setSelectedDiffFile(filename);
    setActiveTab("diffs");
  };

  if (isLoadingPage) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
        Loading read-only Pull Request Intelligence...
      </div>
    );
  }

  const prBreadcrumbs: BreadcrumbSegment[] = [
    { label: "Projects", to: "/projects" },
    ...(project
      ? [{ label: project.name, to: `/projects/${project.id}` }]
      : []),
    { label: "Pull Requests" },
    ...(selectedPrNumber !== null
      ? [{ label: `PR #${selectedPrNumber}` }]
      : []),
  ];

  const headerStatus = prDetail ? getPRStatusBadge(prDetail) : null;
  const showingDemoFixture = Boolean(
    project?.github_link?.is_demo_fixture ||
      demoFixtureNotice ||
      prDetail?.is_demo_fixture,
  );

  return (
    <div className="space-y-5">
      <Breadcrumbs items={prBreadcrumbs} />
      {projectId ? (
        <CodePullRequestTabs projectId={projectId} activeTab="pull-requests" />
      ) : null}

      <PageHeader
        title="Pull Request Intelligence"
        description={
          project?.github_link
            ? showingDemoFixture
              ? `Synthetic local demo pull requests for ${project.github_link.full_name} (offline walkthrough)`
              : `Read-only PR inspection & advisory comparison with Hindsight memories for ${project.github_link.full_name}`
            : "Inspect pull requests read-only and surface historical lessons & risks."
        }
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            {showingDemoFixture ? (
              <StatusBadge variant="warning">Local Demo Fixture</StatusBadge>
            ) : null}
            <StatusBadge variant="success">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3 w-3" />
                Read-Only Advisory
              </span>
            </StatusBadge>
          </div>
        }
        actions={
          project?.github_link ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Pull request state filter"
                value={stateFilter}
                onChange={(e) =>
                  handleStateFilterChange(
                    e.target.value as "open" | "closed" | "all",
                  )
                }
                className="rounded-lg border border-zinc-800 bg-[#10131a] px-3 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="open">Open PRs</option>
                <option value="closed">Closed PRs</option>
                <option value="all">All PRs</option>
              </select>
              <button
                type="button"
                onClick={() => void initialize()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>
          ) : null
        }
      />

      {showingDemoFixture ? (
        <div
          role="note"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <strong>Synthetic Local Demo Data:</strong>{" "}
          {prDetail?.fixture_notice ||
            demoFixtureNotice ||
            "These pull requests and diffs are local deterministic demo fixtures, not fetched from GitHub."}
        </div>
      ) : null}

      {pageError ? (
        <div
          role="alert"
          className={`rounded-xl border p-5 text-sm ${
            pageError.kind === "permission" ||
            pageError.kind === "reconnect" ||
            pageError.kind === "rate_limit"
              ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1.5">
                <p className="font-semibold">
                  {pageError.kind === "permission"
                    ? "GitHub App Read-Only Pull Requests Permission Required"
                    : pageError.kind === "reconnect"
                      ? "GitHub Reconnection Required"
                      : pageError.kind === "rate_limit"
                        ? "GitHub API Rate Limit Reached"
                        : pageError.kind === "unlinked"
                          ? "Repository Not Linked"
                          : "Unable to Load Pull Requests"}
                </p>
                <p className="text-xs leading-relaxed opacity-90">
                  {pageError.message}
                </p>
                {pageError.kind === "permission" ? (
                  <p className="text-xs text-amber-100/80">
                    Required GitHub App step: In GitHub App Permissions &amp;
                    events, set <strong>Pull requests</strong> to{" "}
                    <strong>Read-only</strong> (never write), approve the
                    updated installation permissions on GitHub, then click{" "}
                    <strong>Refresh Installations</strong> in Settings.
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {pageError.kind === "permission" ||
              pageError.kind === "reconnect" ? (
                <Link
                  to="/settings"
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  Open Settings
                </Link>
              ) : pageError.kind === "unlinked" && projectId ? (
                <Link
                  to={`/projects/${projectId}`}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  Link Repository
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {project?.github_link && !pageError ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* PR Selector Column */}
          <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] lg:col-span-4">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <GitPullRequest className="h-4 w-4 text-indigo-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Pull Requests ({pulls.length})
                </h2>
              </div>

              {selectedPrNumber !== null ? (
                <button
                  type="button"
                  onClick={() => setMobileListExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-900 lg:hidden"
                >
                  {mobileListExpanded ? (
                    <>
                      <ChevronUp className="h-3 w-3" />
                      Hide List
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3 w-3" />
                      Switch PR
                    </>
                  )}
                </button>
              ) : null}
            </div>

            <div
              className={
                selectedPrNumber !== null && !mobileListExpanded
                  ? "hidden lg:block"
                  : "block"
              }
            >
              {pulls.length > 0 ? (
                <div className="border-b border-zinc-800/80 px-3 py-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      value={prSearch}
                      onChange={(e) => setPrSearch(e.target.value)}
                      placeholder="Filter PRs by #number, title, author..."
                      aria-label="Filter pull requests"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-2.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              ) : null}

              {pulls.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-400">
                  No {stateFilter} pull requests found in{" "}
                  {project.github_link.full_name}.
                </div>
              ) : filteredPulls.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-400">
                  No pull requests match "{prSearch}".
                </div>
              ) : (
                <ul className="max-h-64 divide-y divide-zinc-800/60 overflow-y-auto lg:max-h-[calc(100vh-17rem)]">
                  {filteredPulls.map((pr) => {
                    const badge = getPRStatusBadge(pr);
                    return (
                      <li key={pr.number}>
                        <button
                          type="button"
                          onClick={() => void handleSelectPR(pr.number)}
                          className={`w-full space-y-1.5 px-4 py-3 text-left transition-colors ${
                            selectedPrNumber === pr.number
                              ? "border-l-2 border-indigo-500 bg-indigo-500/15"
                              : "hover:bg-zinc-900/70"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-medium text-indigo-300">
                              #{pr.number}
                            </span>
                            <StatusBadge variant={badge.variant}>
                              {badge.label}
                            </StatusBadge>
                          </div>
                          <p className="line-clamp-2 text-xs font-medium text-zinc-100">
                            {pr.title}
                          </p>
                          <p className="truncate font-mono text-[11px] text-zinc-500">
                            {pr.head_ref} → {pr.base_ref} · @{pr.author_login}
                          </p>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {/* PR Detail + Tabbed Intelligence & Diff Column */}
          <section className="min-w-0 space-y-4 lg:col-span-8">
            {isLoadingDetail ? (
              <div className="flex items-center gap-3 rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-300">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
                <span>
                  Loading pull request #{selectedPrNumber} metadata &amp; changed
                  files...
                </span>
              </div>
            ) : detailError ? (
              <div
                role="alert"
                className="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-xs text-rose-200 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      Failed to load PR #{selectedPrNumber}
                    </p>
                    <p>{detailError}</p>
                  </div>
                </div>
                {selectedPrNumber !== null ? (
                  <button
                    type="button"
                    onClick={() => void handleSelectPR(selectedPrNumber, false)}
                    className="self-start rounded-lg border border-rose-500/40 bg-rose-500/20 px-3 py-1.5 font-medium text-rose-100 hover:bg-rose-500/30 sm:self-auto"
                  >
                    Retry
                  </button>
                ) : null}
              </div>
            ) : !prDetail ? (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
                <GitPullRequest className="mx-auto h-8 w-8 text-zinc-600" />
                <p className="mt-3 text-sm font-medium text-zinc-200">
                  Select a pull request to inspect
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  Review GitHub metadata, inspect changed file diffs read-only,
                  and run Hindsight-backed advisory intelligence.
                </p>
              </div>
            ) : (
              <>
                {/* Sticky/Compact PR Header Card */}
                <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 space-y-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-indigo-300">
                          #{prDetail.number}
                        </span>
                        {headerStatus ? (
                          <StatusBadge variant={headerStatus.variant}>
                            {headerStatus.label}
                          </StatusBadge>
                        ) : null}
                        <h2 className="text-base font-semibold text-zinc-100 break-words">
                          {prDetail.title}
                        </h2>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                        <span className="font-mono text-zinc-300">
                          @{prDetail.author_login}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-zinc-300">
                          <GitBranch className="h-3.5 w-3.5 text-zinc-500" />
                          {prDetail.head_ref} → {prDetail.base_ref}
                        </span>
                        <span className="font-mono">
                          {prDetail.changed_files_count} file
                          {prDetail.changed_files_count === 1 ? "" : "s"} (
                          <span className="text-emerald-300">
                            +{prDetail.additions}
                          </span>{" "}
                          /{" "}
                          <span className="text-rose-300">
                            -{prDetail.deletions}
                          </span>
                          )
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 self-start">
                      <button
                        type="button"
                        onClick={() => setDraftModalOpen(true)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-600/30"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                        Create Knowledge Draft
                      </button>

                      {!prDetail.is_demo_fixture &&
                      prDetail.html_url.startsWith("https://") ? (
                        <a
                          href={prDetail.html_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-indigo-300 hover:bg-zinc-800"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          View on GitHub
                        </a>
                      ) : (
                        <span className="inline-flex shrink-0 items-center rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200">
                          Local Demo Fixture
                        </span>
                      )}
                    </div>
                  </div>

                  {createdDraftCandidateId ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-200">
                      <span>
                        AI-generated PR draft saved to Knowledge Inbox (pending
                        your review before promotion).
                      </span>
                      <Link
                        to={`/inbox/${encodeURIComponent(createdDraftCandidateId)}`}
                        className="font-medium text-indigo-100 underline hover:text-white"
                      >
                        Review Knowledge Draft →
                      </Link>
                    </div>
                  ) : null}

                  {/* Read-only Guarantee Notice */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
                    <p className="inline-flex items-center gap-1.5 text-[11px] text-emerald-300/90">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Read-only advisory inspection — DEVRECALL never merges,
                        approves, comments on, or modifies GitHub pull requests.
                      </span>
                    </p>
                  </div>
                </div>

                {/* Primary PR Detail Tabs */}
                <div
                  role="tablist"
                  aria-label="Pull request sections"
                  className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800/80 bg-[#10131a] p-1.5"
                >
                  <button
                    type="button"
                    role="tab"
                    id="pr-tab-summary"
                    aria-selected={activeTab === "summary"}
                    aria-controls="pr-panel-summary"
                    onClick={() => setActiveTab("summary")}
                    className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:flex-none ${
                      activeTab === "summary"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
                    }`}
                  >
                    <BrainCircuit className="h-3.5 w-3.5 shrink-0" />
                    <span>Summary &amp; Intelligence</span>
                    {analysis ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          activeTab === "summary"
                            ? "bg-white/20 text-white"
                            : "bg-indigo-500/15 text-indigo-300"
                        }`}
                      >
                        <Sparkles className="h-2.5 w-2.5" />
                        Ready
                      </span>
                    ) : null}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    id="pr-tab-diffs"
                    aria-selected={activeTab === "diffs"}
                    aria-controls="pr-panel-diffs"
                    onClick={() => setActiveTab("diffs")}
                    className={`inline-flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:flex-none ${
                      activeTab === "diffs"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
                    }`}
                  >
                    <FileDiff className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Changed Files &amp; Diffs ({prDetail.changed_files.length})
                    </span>
                    <span
                      className={`font-mono text-[10px] ${
                        activeTab === "diffs"
                          ? "text-indigo-100"
                          : "text-zinc-400"
                      }`}
                    >
                      +{prDetail.additions}/-{prDetail.deletions}
                    </span>
                  </button>
                </div>

                {/* Tab Panels */}
                {activeTab === "summary" ? (
                  <div
                    role="tabpanel"
                    id="pr-panel-summary"
                    aria-labelledby="pr-tab-summary"
                  >
                    <PullRequestSummaryTab
                      projectId={project.id}
                      prDetail={prDetail}
                      analysis={analysis}
                      isAnalyzing={isAnalyzing}
                      analysisError={analysisError}
                      recallBudget={recallBudget}
                      allowPrivateDisclosure={allowPrivateDisclosure}
                      onRecallBudgetChange={setRecallBudget}
                      onAllowPrivateDisclosureChange={setAllowPrivateDisclosure}
                      onAnalyze={() => void handleAnalyzePR()}
                      onInspectFileInDiff={handleInspectFileInDiff}
                    />
                  </div>
                ) : (
                  <div
                    role="tabpanel"
                    id="pr-panel-diffs"
                    aria-labelledby="pr-tab-diffs"
                  >
                    <PullRequestDiffTab
                      projectId={project.id}
                      baseRef={prDetail.base_ref}
                      changedFiles={prDetail.changed_files}
                      totalAdditions={prDetail.additions}
                      totalDeletions={prDetail.deletions}
                      selectedFilename={selectedDiffFile}
                      onSelectFilename={setSelectedDiffFile}
                    />
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      ) : null}

      {project ? (
        <CreatePRKnowledgeDraftModal
          isOpen={draftModalOpen}
          projectId={project.id}
          prDetail={prDetail}
          onClose={() => setDraftModalOpen(false)}
          onCreated={(candidate) => {
            setCreatedDraftCandidateId(candidate.id);
            showToast(
              "PR knowledge draft saved to Knowledge Inbox for review.",
              "success",
            );
          }}
          onFailedPreserved={(candidateId) => {
            setCreatedDraftCandidateId(candidateId);
            showToast(
              "AI normalization failed, but the PR draft source was preserved.",
              "error",
            );
          }}
        />
      ) : null}
    </div>
  );
}
