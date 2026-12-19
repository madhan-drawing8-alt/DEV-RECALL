import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronUp,
  Code2,
  History,
  Loader2,
  Lock,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import {
  ActionBadge,
  AgentAnalysisView,
  OutcomeStatusBadge,
} from "../components/agent/AgentAnalysisView";
import { AgentOutcomePanel } from "../components/agent/AgentOutcomePanel";
import { ExperienceDetailModal } from "../components/experiences/ExperienceDetailModal";
import { ExperienceFormModal } from "../components/experiences/ExperienceFormModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { TagInput } from "../components/ui/TagInput";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import {
  analyzeEngineeringProblem,
  deleteExperience,
  fetchAgentRun,
  fetchAgentRuns,
  fetchAgentStatus,
  fetchProjects,
  recordAgentOutcome,
  syncExperience,
  updateExperience,
} from "../services/api";
import type {
  AgentOutcomePayload,
  AgentOutcomeStatus,
  AgentRunResponse,
  AgentStatusResponse,
  Experience,
  ExperiencePayload,
  HindsightConnectionStatus,
  Project,
  RecallBudget,
} from "../types/api";
import { recordRecentItem } from "../utils/recentHistory";

const HISTORY_PAGE_SIZE = 10;

const HINDSIGHT_BADGE_META: Record<
  HindsightConnectionStatus,
  { variant: "success" | "neutral" | "warning" | "error"; label: string }
> = {
  connected: { variant: "success", label: "Hindsight Connected" },
  disabled: { variant: "neutral", label: "Hindsight Disabled" },
  degraded: { variant: "warning", label: "Hindsight Degraded" },
  unreachable: { variant: "error", label: "Hindsight Unreachable" },
};

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AgentPage() {
  const { showToast } = useToast();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkRunId = searchParams.get("runId");

  const [agentStatus, setAgentStatus] = useState<AgentStatusResponse | null>(
    null,
  );
  const [statusError, setStatusError] = useState<string | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [projects, setProjects] = useState<Project[]>([]);

  // Problem submission form
  const [problemStatement, setProblemStatement] = useState("");
  const [problemContext, setProblemContext] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [technologies, setTechnologies] = useState<string[]>([]);
  const [recallBudget, setRecallBudget] = useState<RecallBudget>("low");
  const [includeCodeContext, setIncludeCodeContext] = useState(false);
  const [allowPrivateCodeDisclosure, setAllowPrivateCodeDisclosure] =
    useState(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [composerCollapsed, setComposerCollapsed] = useState(false);

  // Active run & analysis request state
  const [activeRun, setActiveRun] = useState<AgentRunResponse | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  // Outcome recording state
  const [isRecordingOutcome, setIsRecordingOutcome] = useState(false);
  const [outcomeError, setOutcomeError] = useState<string | null>(null);

  // Run history list
  const [runs, setRuns] = useState<AgentRunResponse[]>([]);
  const [runsTotal, setRunsTotal] = useState(0);
  const [runsPage, setRunsPage] = useState(1);
  const [historyFilterStatus, setHistoryFilterStatus] = useState<
    AgentOutcomeStatus | ""
  >("");
  const [isLoadingRuns, setIsLoadingRuns] = useState(true);
  const [runsError, setRunsError] = useState<string | null>(null);

  // Experience inspection/edit modal state
  const [viewingExp, setViewingExp] = useState<Experience | null>(null);
  const [editingExp, setEditingExp] = useState<Experience | null>(null);
  const [deletingExp, setDeletingExp] = useState<Experience | null>(null);
  const [isDeletingExp, setIsDeletingExp] = useState(false);
  const [syncingExpId, setSyncingExpId] = useState<string | null>(null);

  const loadStatusAndProjects = useCallback(async (signal?: AbortSignal) => {
    setIsLoadingStatus(true);
    setStatusError(null);
    try {
      const [statusResp, projectsResp] = await Promise.all([
        fetchAgentStatus(signal),
        fetchProjects(1, 100, signal),
      ]);
      setAgentStatus(statusResp);
      setProjects(projectsResp.items);
    } catch (error) {
      if ((error as Error).name === "AbortError") {
        return;
      }
      setStatusError(
        error instanceof Error
          ? error.message
          : "Unable to load AI Engineering Agent status.",
      );
    } finally {
      setIsLoadingStatus(false);
    }
  }, []);

  const loadRuns = useCallback(
    async (
      targetPage: number,
      outcomeFilter: AgentOutcomeStatus | "",
      signal?: AbortSignal,
    ) => {
      setIsLoadingRuns(true);
      setRunsError(null);
      try {
        const resp = await fetchAgentRuns(
          {
            outcomeStatus: outcomeFilter,
            page: targetPage,
            pageSize: HISTORY_PAGE_SIZE,
          },
          signal,
        );
        setRuns(resp.items);
        setRunsTotal(resp.total);
        setRunsPage(resp.page);
      } catch (error) {
        if ((error as Error).name === "AbortError") {
          return;
        }
        setRunsError(
          error instanceof Error
            ? error.message
            : "Failed to load previous agent runs.",
        );
      } finally {
        setIsLoadingRuns(false);
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadStatusAndProjects(controller.signal);
    return () => controller.abort();
  }, [loadStatusAndProjects]);

  useEffect(() => {
    const controller = new AbortController();
    void loadRuns(1, historyFilterStatus, controller.signal);
    return () => controller.abort();
  }, [historyFilterStatus, loadRuns]);

  useEffect(() => {
    if (!deepLinkRunId) {
      return;
    }
    let cancelled = false;
    fetchAgentRun(deepLinkRunId)
      .then((run) => {
        if (!cancelled) {
          setActiveRun(run);
          setAnalyzeError(null);
          setOutcomeError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          showToast(
            "Agent run could not be found or is no longer accessible.",
            "error",
          );
          const next = new URLSearchParams(searchParams);
          next.delete("runId");
          setSearchParams(next, { replace: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [deepLinkRunId, searchParams, setSearchParams, showToast]);

  useEffect(() => {
    if (!activeRun || !user?.id) {
      return;
    }
    recordRecentItem(user.id, {
      id: `agent:${activeRun.id}`,
      type: "agent_run",
      title: activeRun.problem_statement,
      subtitle: `${activeRun.recommended_action}${
        activeRun.project_name ? ` · ${activeRun.project_name}` : ""
      }`,
      breadcrumb: `AI Agent → ${activeRun.project_name || "Workspace"}`,
      href: `/agent?runId=${encodeURIComponent(activeRun.id)}`,
    });
  }, [activeRun, user?.id]);

  const handleAnalyzeSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedProblem = problemStatement.trim();
    if (trimmedProblem.length < 5) {
      setAnalyzeError(
        "Please describe the engineering problem in at least 5 characters.",
      );
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeError(null);
    setOutcomeError(null);
    try {
      const result = await analyzeEngineeringProblem({
        problem_statement: trimmedProblem,
        problem_context: problemContext.trim() || null,
        project_id: selectedProjectId || null,
        technologies,
        recall_budget: recallBudget,
        include_code_context: includeCodeContext,
        allow_private_code_llm_disclosure:
          includeCodeContext && allowPrivateCodeDisclosure,
      });
      setActiveRun(result);
      setRuns((prev) => [
        result,
        ...prev.filter((item) => item.id !== result.id),
      ]);
      setRunsTotal((prev) => prev + 1);
      setComposerCollapsed(true);
      showToast(`Analysis complete: ${result.recommended_action}`, "success");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Agent problem analysis failed.";
      setAnalyzeError(message);
      showToast(message, "error");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSelectRun = async (runItem: AgentRunResponse) => {
    setActiveRun(runItem);
    setAnalyzeError(null);
    setOutcomeError(null);
    try {
      const fresh = await fetchAgentRun(runItem.id);
      setActiveRun(fresh);
    } catch {
      // Keep immediately selected run item if background refresh fails.
    }
  };

  const handleRecordOutcome = async (payload: AgentOutcomePayload) => {
    if (!activeRun) {
      return;
    }
    setIsRecordingOutcome(true);
    setOutcomeError(null);
    try {
      const updated = await recordAgentOutcome(activeRun.id, payload);
      setActiveRun(updated);
      setRuns((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      showToast("Outcome recorded.", "success");
      if (historyFilterStatus && updated.outcome_status !== historyFilterStatus) {
        void loadRuns(1, historyFilterStatus);
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to record outcome.";
      setOutcomeError(message);
      showToast(message, "error");
    } finally {
      setIsRecordingOutcome(false);
    }
  };

  const replaceUpdatedExperienceInRuns = (updated: Experience) => {
    setActiveRun((prev) => {
      if (!prev) {
        return prev;
      }
      return {
        ...prev,
        recalled_experiences: prev.recalled_experiences.map((item) =>
          item.experience.id === updated.id
            ? { ...item, experience: updated }
            : item,
        ),
        outcome_experience:
          prev.outcome_experience?.id === updated.id
            ? updated
            : prev.outcome_experience,
      };
    });
  };

  const handleUpdateExperience = async (payload: ExperiencePayload) => {
    if (!editingExp) {
      return;
    }
    const updated = await updateExperience(editingExp.id, payload);
    replaceUpdatedExperienceInRuns(updated);
    if (viewingExp?.id === updated.id) {
      setViewingExp(updated);
    }
    setEditingExp(null);
    showToast("Engineering experience updated.", "success");
  };

  const handleRetrySyncExperience = async (exp: Experience) => {
    setSyncingExpId(exp.id);
    try {
      const updated = await syncExperience(exp.id);
      replaceUpdatedExperienceInRuns(updated);
      if (viewingExp?.id === updated.id) {
        setViewingExp(updated);
      }
      showToast(
        updated.hindsight_sync_status === "synced"
          ? "Experience synced to Hindsight."
          : updated.hindsight_sync_error || "Sync retry failed.",
        updated.hindsight_sync_status === "synced" ? "success" : "error",
      );
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Sync failed.",
        "error",
      );
    } finally {
      setSyncingExpId(null);
    }
  };

  const handleDeleteExperience = async () => {
    if (!deletingExp) {
      return;
    }
    setIsDeletingExp(true);
    try {
      await deleteExperience(deletingExp.id);
      const deletedId = deletingExp.id;
      setDeletingExp(null);
      setViewingExp(null);
      setActiveRun((prev) =>
        prev
          ? {
              ...prev,
              recalled_experiences: prev.recalled_experiences.filter(
                (item) => item.experience.id !== deletedId,
              ),
              outcome_experience:
                prev.outcome_experience?.id === deletedId
                  ? null
                  : prev.outcome_experience,
              outcome_experience_id:
                prev.outcome_experience_id === deletedId
                  ? null
                  : prev.outcome_experience_id,
            }
          : prev,
      );
      showToast("Engineering experience deleted.", "success");
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to delete experience.",
        "error",
      );
    } finally {
      setIsDeletingExp(false);
    }
  };

  const llmBadge = (() => {
    if (isLoadingStatus) {
      return <StatusBadge variant="neutral">Checking LLM...</StatusBadge>;
    }
    if (!agentStatus) {
      return <StatusBadge variant="error">Status Unavailable</StatusBadge>;
    }
    if (agentStatus.llm_status === "ready") {
      return (
        <StatusBadge variant="success">
          LLM Ready ({agentStatus.llm_provider} · {agentStatus.llm_model})
        </StatusBadge>
      );
    }
    if (agentStatus.llm_status === "unconfigured") {
      return <StatusBadge variant="warning">LLM Unconfigured</StatusBadge>;
    }
    return <StatusBadge variant="neutral">LLM Disabled</StatusBadge>;
  })();

  const hindsightBadge = (() => {
    if (isLoadingStatus || !agentStatus) {
      return null;
    }
    const meta = HINDSIGHT_BADGE_META[agentStatus.hindsight_status];
    return <StatusBadge variant={meta.variant}>{meta.label}</StatusBadge>;
  })();

  const totalRunPages = Math.max(1, Math.ceil(runsTotal / HISTORY_PAGE_SIZE));
  const selectedProject =
    projects.find((proj) => proj.id === selectedProjectId) ?? null;
  const hasAnyPrivateLinkedRepo = selectedProject
    ? Boolean(selectedProject.github_link?.is_private)
    : projects.some((proj) => Boolean(proj.github_link?.is_private));

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI Engineering Agent"
        description="Remember → Recall → Learn → Reuse: evaluate problems against Hindsight memories & code before deciding to REUSE, ADAPT, or CREATE."
        badge={
          <div className="flex flex-wrap items-center gap-2">
            {llmBadge}
            {hindsightBadge}
          </div>
        }
        actions={
          <button
            type="button"
            onClick={() => {
              void loadStatusAndProjects();
              void loadRuns(runsPage, historyFilterStatus);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Status
          </button>
        }
      />

      {statusError ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <div>{statusError}</div>
        </div>
      ) : null}

      {agentStatus && agentStatus.llm_status !== "ready" ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p>
            <span className="font-semibold text-amber-100">
              Backend LLM Provider Not Ready:
            </span>{" "}
            Set{" "}
            <span className="font-mono">
              {agentStatus.missing_config.join(", ") || "LLM configuration"}
            </span>{" "}
            in <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono">backend/.env</code>.
            DEVRECALL never fabricates AI responses when credentials are absent.
          </p>
        </div>
      ) : null}

      {agentStatus && agentStatus.hindsight_status === "unreachable" ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div>
            Hindsight Cloud is unreachable. Runs will default cleanly to CREATE
            with zero fabricated history, and outcomes are still saved locally.
          </div>
        </div>
      ) : null}

      {/* Compact Problem Composer */}
      <section
        aria-label="Submit Engineering Problem"
        className="rounded-xl border border-zinc-800/90 bg-zinc-900/50"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2 text-xs font-semibold tracking-wider text-zinc-200 uppercase">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
            <span>Ask the Engineering Agent</span>
            {composerCollapsed && activeRun ? (
              <span className="truncate font-normal normal-case tracking-normal text-zinc-400">
                — Inspecting: {activeRun.problem_statement}
              </span>
            ) : null}
          </div>

          <button
            type="button"
            aria-expanded={!composerCollapsed}
            onClick={() => setComposerCollapsed((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:border-zinc-700 hover:text-white"
          >
            {composerCollapsed ? "New / Edit Problem" : "Minimize"}
            {composerCollapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {!composerCollapsed ? (
          <form
            onSubmit={handleAnalyzeSubmit}
            className="space-y-3 border-t border-zinc-800/80 px-4 py-3.5 sm:px-5"
          >
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <label
                  htmlFor="agent-problem-statement"
                  className="mb-1 block text-xs font-medium text-zinc-300"
                >
                  Engineering Problem <span className="text-rose-400">*</span>
                </label>
                <textarea
                  id="agent-problem-statement"
                  rows={2}
                  required
                  value={problemStatement}
                  onChange={(e) => setProblemStatement(e.target.value)}
                  placeholder="Describe the engineering challenge, bug, or architectural choice..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-col justify-between gap-2.5 lg:col-span-4">
                <div>
                  <label
                    htmlFor="agent-project-select"
                    className="mb-1 block text-xs font-medium text-zinc-300"
                  >
                    Project Scope
                  </label>
                  <select
                    id="agent-project-select"
                    value={selectedProjectId}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">All Authorized Projects</option>
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                </div>

                <label
                  title="Matches indexed repository source code (SQLite FTS5) alongside engineering memories"
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-200"
                >
                  <input
                    type="checkbox"
                    checked={includeCodeContext}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIncludeCodeContext(checked);
                      if (!checked) {
                        setAllowPrivateCodeDisclosure(false);
                      }
                    }}
                    className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                  />
                  <Code2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate font-medium">
                    Include Repository Code Context
                  </span>
                </label>
              </div>
            </div>

            {includeCodeContext && hasAnyPrivateLinkedRepo ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5">
                <label className="flex cursor-pointer items-start gap-2.5 text-xs text-amber-100">
                  <input
                    type="checkbox"
                    checked={allowPrivateCodeDisclosure}
                    onChange={(e) =>
                      setAllowPrivateCodeDisclosure(e.target.checked)
                    }
                    className="mt-0.5 h-3.5 w-3.5 rounded border-amber-500/50 bg-zinc-900 text-amber-500 focus:ring-amber-500"
                  />
                  <span>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Lock className="h-3 w-3 text-amber-300" />
                      Private Repository Disclosure Consent:
                    </span>{" "}
                    Allow sending matched source excerpts (never secrets or .env
                    files) to the configured LLM provider.
                  </span>
                </label>
              </div>
            ) : null}

            {showAdvancedOptions ? (
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 md:grid-cols-3">
                <div className="space-y-1">
                  <label
                    htmlFor="agent-problem-context"
                    className="block text-[11px] font-medium text-zinc-400"
                  >
                    Technical Constraints (Optional)
                  </label>
                  <input
                    id="agent-problem-context"
                    type="text"
                    value={problemContext}
                    onChange={(e) => setProblemContext(e.target.value)}
                    placeholder="Stack constraints, failure symptoms..."
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="agent-recall-budget"
                    title="Controls how deeply Hindsight searches past project memories"
                    className="block text-[11px] font-medium text-zinc-400"
                  >
                    Memory Search Depth
                  </label>
                  <select
                    id="agent-recall-budget"
                    value={recallBudget}
                    onChange={(e) =>
                      setRecallBudget(e.target.value as RecallBudget)
                    }
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="low">Low (Fast)</option>
                    <option value="mid">Medium (Balanced)</option>
                    <option value="high">High (Deep Recall)</option>
                  </select>
                </div>

                <div>
                  <TagInput
                    id="agent-technologies"
                    label="Technologies (Optional)"
                    values={technologies}
                    onChange={setTechnologies}
                    placeholder="FastAPI, SQLite, React..."
                  />
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  aria-expanded={showAdvancedOptions}
                  onClick={() => setShowAdvancedOptions((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {showAdvancedOptions
                    ? "Hide Context & Depth"
                    : "Context, Depth & Tags"}
                </button>
                <span className="hidden text-[11px] text-zinc-500 sm:inline">
                  Read-only advisory: never modifies code or merges PRs.
                </span>
              </div>

              <button
                type="submit"
                disabled={isAnalyzing || problemStatement.trim().length < 5}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isAnalyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {isAnalyzing ? "Analyzing..." : "Analyze Problem"}
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Main Two-Column Workspace: Left = Recommendation & Evidence, Right = Outcome & History */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7 xl:col-span-8">
          {isAnalyzing ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-6 py-12 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
              <p className="mt-3 text-sm font-medium text-zinc-200">
                Searching engineering memories and building grounded analysis...
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Checking your saved experiences and verifying evidence citations.
              </p>
            </div>
          ) : analyzeError ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-200">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <div className="space-y-1">
                  <div className="font-semibold text-rose-100">
                    Analysis Request Failed
                  </div>
                  <p className="text-xs text-rose-200/90">{analyzeError}</p>
                </div>
              </div>
            </div>
          ) : activeRun ? (
            <AgentAnalysisView
              run={activeRun}
              onInspectExperience={setViewingExp}
            />
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/25 p-8 text-center">
              <Bot className="mx-auto h-8 w-8 text-zinc-600" />
              <h2 className="mt-3 text-sm font-semibold text-zinc-200">
                Ready for Grounded Engineering Analysis
              </h2>
              <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-400">
                Submit a problem above or select a previous run on the right to
                compare REUSE, ADAPT, or CREATE recommendations against real
                engineering evidence and record outcomes.
              </p>
            </div>
          )}
        </div>

        {/* Decision / Outcome & Run History Rail (Visible Next to Recommendation on Desktop/Laptop) */}
        <aside className="space-y-4 lg:col-span-5 xl:col-span-4">
          {activeRun && !isAnalyzing ? (
            <AgentOutcomePanel
              run={activeRun}
              projects={projects}
              isSubmitting={isRecordingOutcome}
              errorMessage={outcomeError}
              onSubmitOutcome={handleRecordOutcome}
              onInspectExperience={setViewingExp}
            />
          ) : null}

          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-300 uppercase">
                <History className="h-3.5 w-3.5 text-indigo-400" />
                Previous Runs ({runsTotal})
              </div>
              <select
                aria-label="Filter runs by outcome status"
                value={historyFilterStatus}
                onChange={(e) =>
                  setHistoryFilterStatus(
                    e.target.value as AgentOutcomeStatus | "",
                  )
                }
                className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs text-zinc-300 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">All Outcomes</option>
                <option value="pending">Pending</option>
                <option value="accepted">Accepted</option>
                <option value="modified">Modified</option>
                <option value="rejected">Rejected</option>
                <option value="successfully_tested">Successfully Tested</option>
              </select>
            </div>

            {isLoadingRuns ? (
              <div className="space-y-2 pt-3">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 animate-pulse rounded-lg border border-zinc-800/60 bg-zinc-900/60"
                  />
                ))}
              </div>
            ) : runsError ? (
              <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {runsError}
              </div>
            ) : runs.length === 0 ? (
              <p className="mt-4 text-center text-xs text-zinc-500">
                {historyFilterStatus
                  ? "No agent runs match the selected outcome filter."
                  : "No previous agent runs recorded yet."}
              </p>
            ) : (
              <div className="mt-3 max-h-[360px] space-y-2 overflow-y-auto pr-0.5">
                {runs.map((item) => {
                  const isSelected = activeRun?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleSelectRun(item)}
                      className={`w-full rounded-lg border p-2.5 text-left transition-colors ${
                        isSelected
                          ? "border-indigo-500/60 bg-indigo-500/10"
                          : "border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700 hover:bg-zinc-900/80"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <ActionBadge action={item.recommended_action} />
                          <OutcomeStatusBadge status={item.outcome_status} />
                        </div>
                        <span className="text-[10px] text-zinc-500">
                          {formatShortDate(item.created_at)}
                        </span>
                      </div>

                      <p className="mt-1.5 line-clamp-2 text-xs font-medium text-zinc-200">
                        {item.problem_statement}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                        <span>{item.project_name ?? "All Projects"}</span>
                        <span>
                          {item.recalled_experiences.length} memories ·{" "}
                          {item.evidence.length} cited
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {totalRunPages > 1 ? (
              <div className="mt-3 flex items-center justify-between border-t border-zinc-800/80 pt-3 text-xs text-zinc-400">
                <span>
                  Page {runsPage} / {totalRunPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={runsPage <= 1 || isLoadingRuns}
                    onClick={() =>
                      void loadRuns(runsPage - 1, historyFilterStatus)
                    }
                    className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 hover:bg-zinc-900 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={runsPage >= totalRunPages || isLoadingRuns}
                    onClick={() =>
                      void loadRuns(runsPage + 1, historyFilterStatus)
                    }
                    className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 hover:bg-zinc-900 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      </div>

      {/* Inspect / Edit / Delete Modals for Linked Memories */}
      <ExperienceDetailModal
        experience={viewingExp}
        isSyncing={Boolean(viewingExp && syncingExpId === viewingExp.id)}
        onClose={() => setViewingExp(null)}
        onEdit={(exp) => {
          setViewingExp(null);
          setEditingExp(exp);
        }}
        onDelete={(exp) => setDeletingExp(exp)}
        onRetrySync={(exp) => void handleRetrySyncExperience(exp)}
      />

      <ExperienceFormModal
        open={Boolean(editingExp)}
        initialExperience={editingExp}
        projects={projects}
        onClose={() => setEditingExp(null)}
        onSubmit={handleUpdateExperience}
      />

      <ConfirmDialog
        open={Boolean(deletingExp)}
        title="Delete engineering experience?"
        description={`Delete "${deletingExp?.title ?? ""}" from DEVRECALL and remove its Hindsight document? This action cannot be undone.`}
        confirmLabel="Delete Experience"
        isSubmitting={isDeletingExp}
        onConfirm={() => void handleDeleteExperience()}
        onCancel={() => setDeletingExp(null)}
      />
    </div>
  );
}
