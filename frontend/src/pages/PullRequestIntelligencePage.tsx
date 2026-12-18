import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BrainCircuit,
  Code2,
  ExternalLink,
  FileDiff,
  GitPullRequest,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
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

export function PullRequestIntelligencePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { showToast } = useToast();

  const [project, setProject] = useState<Project | null>(null);
  const [stateFilter, setStateFilter] = useState<"open" | "closed" | "all">("open");
  const [pulls, setPulls] = useState<PullRequestSummary[]>([]);
  const [selectedPrNumber, setSelectedPrNumber] = useState<number | null>(null);
  const [prDetail, setPrDetail] = useState<PullRequestDetailResponse | null>(null);
  const [analysis, setAnalysis] = useState<PullRequestAnalyzeResponse | null>(null);

  const [recallBudget, setRecallBudget] = useState<RecallBudget>("low");
  const [allowPrivateDisclosure, setAllowPrivateDisclosure] = useState(false);

  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [pageError, setPageError] = useState<{
    kind: "permission" | "reconnect" | "rate_limit" | "unlinked" | "generic";
    message: string;
  } | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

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
      } catch (error) {
        setPulls([]);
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
    setPrDetail(null);
    setAnalysis(null);
    setSelectedPrNumber(null);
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

  const handleSelectPR = async (prNumber: number) => {
    if (!projectId) {
      return;
    }
    setSelectedPrNumber(prNumber);
    setIsLoadingDetail(true);
    setAnalysis(null);
    setAnalysisError(null);
    try {
      const detail = await fetchProjectPullRequestDetail(projectId, prNumber);
      setPrDetail(detail);
    } catch (error) {
      setPrDetail(null);
      showToast(
        error instanceof Error ? error.message : "Failed to load pull request details.",
        "error",
      );
    } finally {
      setIsLoadingDetail(false);
    }
  };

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

  if (isLoadingPage) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
        Loading read-only Pull Request Intelligence...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to={projectId ? `/projects/${projectId}` : "/projects"}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to {project?.name || "Project"}
        </Link>
      </div>

      <PageHeader
        title="Pull Request Intelligence"
        description={
          project?.github_link
            ? `Read-only PR comparison with Hindsight memories & indexed code for ${project.github_link.full_name}`
            : "Inspect pull requests and surface historical lessons & risks."
        }
        badge={
          <StatusBadge variant="success">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3 w-3" />
              Read-Only Advisory
            </span>
          </StatusBadge>
        }
        actions={
          project?.github_link ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Pull request state filter"
                value={stateFilter}
                onChange={(e) =>
                  setStateFilter(e.target.value as "open" | "closed" | "all")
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
              {pageError.kind === "permission" || pageError.kind === "reconnect" ? (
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
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* PR List Column */}
          <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] lg:col-span-4">
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <GitPullRequest className="h-4 w-4 text-indigo-400" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Pull Requests ({pulls.length})
                </h2>
              </div>
            </div>

            {pulls.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-400">
                No {stateFilter} pull requests found in {project.github_link.full_name}.
              </div>
            ) : (
              <ul className="divide-y divide-zinc-800/60">
                {pulls.map((pr) => (
                  <li key={pr.number}>
                    <button
                      type="button"
                      onClick={() => void handleSelectPR(pr.number)}
                      className={`w-full space-y-1.5 px-4 py-3 text-left transition-colors ${
                        selectedPrNumber === pr.number
                          ? "bg-indigo-500/15"
                          : "hover:bg-zinc-900/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-indigo-300">
                          #{pr.number}
                        </span>
                        <StatusBadge
                          variant={pr.state === "open" ? "success" : "neutral"}
                        >
                          {pr.draft ? "Draft" : pr.state}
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
                ))}
              </ul>
            )}
          </section>

          {/* PR Detail + Intelligence Column */}
          <section className="min-w-0 space-y-4 lg:col-span-8">
            {isLoadingDetail ? (
              <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
                Loading pull request details &amp; changed files...
              </div>
            ) : !prDetail ? (
              <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
                <GitPullRequest className="mx-auto h-8 w-8 text-zinc-600" />
                <p className="mt-3 text-sm font-medium text-zinc-200">
                  Select a pull request to inspect
                </p>
                <p className="mt-1 text-xs text-zinc-400">
                  Review changed files read-only and compare them against Hindsight
                  engineering memories and indexed repository code.
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm text-indigo-300">
                          #{prDetail.number}
                        </span>
                        <h2 className="text-base font-semibold text-zinc-100">
                          {prDetail.title}
                        </h2>
                      </div>
                      <p className="font-mono text-xs text-zinc-400">
                        {prDetail.head_ref} → {prDetail.base_ref} ·{" "}
                        {prDetail.changed_files_count} files (+
                        {prDetail.additions} / -{prDetail.deletions})
                      </p>
                    </div>
                    <a
                      href={prDetail.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs text-indigo-300 hover:bg-zinc-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      View on GitHub
                    </a>
                  </div>

                  {prDetail.body ? (
                    <p className="whitespace-pre-wrap rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs leading-relaxed text-zinc-300">
                      {prDetail.body}
                    </p>
                  ) : null}

                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      <FileDiff className="h-3.5 w-3.5 text-indigo-400" />
                      Changed Files ({prDetail.changed_files.length})
                    </div>
                    <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                      {prDetail.changed_files.map((file) => (
                        <div
                          key={file.filename}
                          className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="break-all font-mono text-zinc-200">
                              {file.filename}
                            </span>
                            <span className="font-mono text-[11px] text-zinc-400">
                              {file.status} · +{file.additions} / -{file.deletions}
                            </span>
                          </div>
                          {file.patch_redacted_reason ? (
                            <p className="mt-1.5 text-[11px] text-amber-300">
                              {file.patch_redacted_reason}
                            </p>
                          ) : file.patch_preview ? (
                            <pre className="mt-2 max-h-36 overflow-auto rounded bg-[#0b0e14] p-2 font-mono text-[11px] text-zinc-300">
                              <code>{file.patch_preview}</code>
                            </pre>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* PR Intelligence Controls */}
                  <div className="space-y-3 border-t border-zinc-800/80 pt-4">
                    {prDetail.is_private ? (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-amber-100">
                          <input
                            type="checkbox"
                            checked={allowPrivateDisclosure}
                            onChange={(e) =>
                              setAllowPrivateDisclosure(e.target.checked)
                            }
                            className="mt-0.5 h-4 w-4 rounded border-amber-500/50 bg-zinc-900"
                          />
                          <span className="space-y-0.5">
                            <span className="flex items-center gap-1.5 font-semibold">
                              <Lock className="h-3.5 w-3.5 text-amber-300" />
                              Private Repository Diff &amp; Code Disclosure Consent
                            </span>
                            <span className="block text-[11px] text-amber-200/90">
                              This repository is private. Allow DEVRECALL to send
                              sanitized PR diffs and matched indexed code excerpts
                              (excluding .env/secrets) to the configured LLM.
                            </span>
                          </span>
                        </label>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs text-zinc-400">
                        <label htmlFor="pr-recall-budget">Memory Depth:</label>
                        <select
                          id="pr-recall-budget"
                          value={recallBudget}
                          onChange={(e) =>
                            setRecallBudget(e.target.value as RecallBudget)
                          }
                          className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-200"
                        >
                          <option value="low">Low</option>
                          <option value="mid">Medium</option>
                          <option value="high">High</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() => void handleAnalyzePR()}
                        className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
                      >
                        {isAnalyzing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {isAnalyzing
                          ? "Analyzing PR..."
                          : "Analyze PR Intelligence"}
                      </button>
                    </div>
                  </div>
                </div>

                {analysisError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
                  >
                    {analysisError}
                  </div>
                ) : null}

                {analysis ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                          PR Intelligence Summary
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {analysis.llm_provider} · {analysis.llm_model}
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed text-zinc-100">
                        {analysis.summary}
                      </p>
                      <p className="text-[11px] text-emerald-300/90">
                        {analysis.read_only_notice}
                      </p>
                    </div>

                    {analysis.code_retrieval_status === "private_consent_required" ? (
                      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
                        {analysis.code_retrieval_notice}
                      </div>
                    ) : null}

                    <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        <ShieldAlert className="h-4 w-4 text-amber-400" />
                        Historical Risks &amp; Lessons ({analysis.historical_risks.length})
                      </div>
                      {analysis.historical_risks.length === 0 ? (
                        <p className="text-xs text-zinc-400">
                          No specific historical risks matched retrieved experiences.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {analysis.historical_risks.map((risk, idx) => (
                            <div
                              key={idx}
                              className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge
                                  variant={
                                    risk.severity === "high"
                                      ? "error"
                                      : risk.severity === "medium"
                                        ? "warning"
                                        : "neutral"
                                  }
                                >
                                  {risk.severity.toUpperCase()}
                                </StatusBadge>
                                <span className="text-xs font-semibold text-zinc-100">
                                  {risk.title}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-300">
                                {risk.description}
                              </p>
                              {risk.related_file_path ? (
                                <p className="font-mono text-[11px] text-indigo-300">
                                  File: {risk.related_file_path}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                        <Sparkles className="h-4 w-4 text-indigo-400" />
                        Evidence-Backed Suggestions ({analysis.suggestions.length})
                      </div>
                      {analysis.suggestions.length === 0 ? (
                        <p className="text-xs text-zinc-400">
                          No additional developer suggestions emitted.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {analysis.suggestions.map((sug, idx) => (
                            <div
                              key={idx}
                              className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge variant="info">
                                  {sug.evidence_type}
                                </StatusBadge>
                                <span className="text-xs font-semibold text-zinc-100">
                                  {sug.title}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-200">
                                {sug.suggestion}
                              </p>
                              <p className="text-[11px] text-zinc-400">
                                {sug.rationale}
                              </p>
                              {sug.file_path ? (
                                <p className="font-mono text-[11px] text-indigo-300">
                                  File: {sug.file_path}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
                          <BrainCircuit className="h-3.5 w-3.5 text-indigo-400" />
                          Hindsight Memories Cited ({analysis.memory_evidence.length})
                        </div>
                        {analysis.memory_evidence.length === 0 ? (
                          <p className="text-xs text-zinc-500">
                            No Hindsight memories cited ({analysis.recall_status}).
                          </p>
                        ) : (
                          analysis.memory_evidence.map((m) => (
                            <div
                              key={m.experience_id}
                              className="rounded border border-zinc-800 bg-zinc-950 p-2.5 text-xs"
                            >
                              <p className="font-medium text-zinc-200">
                                {m.experience_title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-zinc-400">
                                {m.rationale}
                              </p>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
                          <Code2 className="h-3.5 w-3.5 text-emerald-400" />
                          Indexed Code Cited ({analysis.code_evidence.length})
                        </div>
                        {analysis.code_evidence.length === 0 ? (
                          <p className="text-xs text-zinc-500">
                            No indexed code chunks cited ({analysis.code_retrieval_status}).
                          </p>
                        ) : (
                          analysis.code_evidence.map((c) => (
                            <div
                              key={c.chunk_id}
                              className="rounded border border-zinc-800 bg-zinc-950 p-2.5 text-xs"
                            >
                              <p className="font-mono text-indigo-300">
                                {c.file_path} (L{c.start_line}–L{c.end_line})
                              </p>
                              <p className="mt-0.5 text-[11px] text-zinc-400">
                                {c.rationale}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
