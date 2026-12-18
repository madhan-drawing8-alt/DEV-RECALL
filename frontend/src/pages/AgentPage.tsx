import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Bot,
  Code2,
  History,
  Loader2,
  Lock,
  RefreshCw,
  Send,
  Sparkles,
} from "lucide-react";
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

  // Workspace reference & status data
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
      showToast(
        `Analysis complete (${result.recommended_action}).`,
        "success",
      );
      void loadRuns(1, historyFilterStatus);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Engineering analysis request failed.";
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
    <div className="space-y-6">
      <PageHeader
        title="AI Engineering Agent"
        description="Analyze engineering problems against your team's recalled Hindsight memories to decide whether to REUSE, ADAPT, or CREATE — and record real outcomes."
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Status
          </button>
        }
      />

      {statusError ? (
        <div className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <div>{statusError}</div>
        </div>
      ) : null}

      {agentStatus && agentStatus.llm_status !== "ready" ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div className="space-y-1">
            <p className="font-semibold text-amber-100">
              Backend LLM Provider Not Ready
            </p>
            <p>
              Set the missing backend configuration in{" "}
              <code className="rounded bg-zinc-900 px-1 py-0.5 font-mono text-[11px]">
                backend/.env
              </code>{" "}
              to run live analysis:{" "}
              <span className="font-mono">
                {agentStatus.missing_config.join(", ") || "LLM configuration"}
              </span>
              . DEVRECALL never fabricates AI responses when credentials are
              absent.
            </p>
          </div>
        </div>
      ) : null}

      {agentStatus && agentStatus.hindsight_status === "unreachable" ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div>
            Hindsight Cloud is currently unreachable. Agent runs will proceed
            without historical memories (defaulting cleanly to CREATE with no
            fabricated references), and recorded outcomes will be preserved in
            SQLite for later sync.
          </div>
        </div>
      ) : null}

      {/* Problem Analysis Form */}
      <form
        onSubmit={handleAnalyzeSubmit}
        className="space-y-4 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-300 uppercase">
          <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
          Submit Engineering Problem
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="agent-problem-statement"
            className="block text-xs font-medium text-zinc-300"
          >
            Engineering Problem <span className="text-rose-400">*</span>
          </label>
          <textarea
            id="agent-problem-statement"
            rows={3}
            required
            value={problemStatement}
            onChange={(e) => setProblemStatement(e.target.value)}
            placeholder="Describe the engineering challenge, design decision, or recurring bug you want to solve..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="agent-problem-context"
            className="block text-xs font-medium text-zinc-300"
          >
            Technical Context &amp; Constraints (Optional)
          </label>
          <textarea
            id="agent-problem-context"
            rows={2}
            value={problemContext}
            onChange={(e) => setProblemContext(e.target.value)}
            placeholder="Add stack constraints, failure symptoms, latency limits, or compatibility boundaries..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <label
              htmlFor="agent-project-select"
              className="block text-xs font-medium text-zinc-300"
            >
              Project Scope (Optional)
            </label>
            <select
              id="agent-project-select"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Authorized Projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="agent-recall-budget"
              className="block text-xs font-medium text-zinc-300"
            >
              Hindsight Recall Depth
            </label>
            <select
              id="agent-recall-budget"
              value={recallBudget}
              onChange={(e) => setRecallBudget(e.target.value as RecallBudget)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="low">Low (Fast)</option>
              <option value="mid">Medium (Balanced)</option>
              <option value="high">High (Deep Recall)</option>
            </select>
          </div>

          <div>
            <TagInput
              id="agent-technologies"
              label="Relevant Technologies (Optional)"
              values={technologies}
              onChange={setTechnologies}
              placeholder="FastAPI, SQLite, React..."
            />
          </div>
        </div>

        {/* Dual Retrieval Controls & Private Code Disclosure Consent */}
        <div className="space-y-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3.5">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-zinc-200">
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
              className="mt-0.5 h-4 w-4 rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
            />
            <span className="space-y-0.5">
              <span className="flex items-center gap-1.5 font-medium text-zinc-100">
                <Code2 className="h-3.5 w-3.5 text-emerald-400" />
                Dual Retrieval: Include Indexed Repository Source Code (SQLite FTS5)
              </span>
              <span className="block text-[11px] text-zinc-400">
                Combines Hindsight historical memories with matching source-code
                chunks from your indexed GitHub repositories.
              </span>
            </span>
          </label>

          {includeCodeContext && hasAnyPrivateLinkedRepo ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-amber-100">
                <input
                  type="checkbox"
                  checked={allowPrivateCodeDisclosure}
                  onChange={(e) =>
                    setAllowPrivateCodeDisclosure(e.target.checked)
                  }
                  className="mt-0.5 h-4 w-4 rounded border-amber-500/50 bg-zinc-900 text-amber-500 focus:ring-amber-500"
                />
                <span className="space-y-1">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <Lock className="h-3.5 w-3.5 text-amber-300" />
                    Private Repository LLM Disclosure Consent
                  </span>
                  <span className="block text-[11px] leading-relaxed text-amber-200/90">
                    One or more accessible repositories are private. Checking
                    this grants explicit consent to send small matched source
                    excerpts (never .env files, keys, or binaries) to the
                    configured external LLM provider. Leave unchecked to keep
                    private source code out of external LLM prompts.
                  </span>
                </span>
              </label>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
          <p className="text-xs text-zinc-500">
            Read-only advisory workflow: recommendations never modify source
            code or run commits automatically.
          </p>
          <button
            type="submit"
            disabled={isAnalyzing || problemStatement.trim().length < 5}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isAnalyzing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            {isAnalyzing ? "Recalling & Analyzing..." : "Analyze Problem"}
          </button>
        </div>
      </form>

      {/* Main Analysis + Run History Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          {isAnalyzing ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-6 py-14 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-400" />
              <p className="mt-3 text-sm font-medium text-zinc-200">
                Querying Hindsight memories and generating grounded analysis...
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Hydrating authorized SQLite experiences and checking evidence
                links.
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
            <>
              <AgentAnalysisView
                run={activeRun}
                onInspectExperience={setViewingExp}
              />
              <AgentOutcomePanel
                run={activeRun}
                projects={projects}
                isSubmitting={isRecordingOutcome}
                errorMessage={outcomeError}
                onSubmitOutcome={handleRecordOutcome}
                onInspectExperience={setViewingExp}
              />
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/25 p-10 text-center">
              <Bot className="mx-auto h-9 w-9 text-zinc-600" />
              <h2 className="mt-3 text-sm font-semibold text-zinc-200">
                Ready for Grounded Engineering Analysis
              </h2>
              <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-400">
                Submit a problem above or select a previous run from history to
                review structured reasoning, inspect verified vs. unverified
                memories, and record real-world outcomes back into DEVRECALL.
              </p>
            </div>
          )}
        </div>

        {/* Previous Agent Runs History Sidebar */}
        <aside className="space-y-3 xl:col-span-4">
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
              <div className="space-y-2.5 pt-3">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-20 animate-pulse rounded-lg border border-zinc-800/60 bg-zinc-900/60"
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
              <div className="mt-3 space-y-2">
                {runs.map((item) => {
                  const isSelected = activeRun?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleSelectRun(item)}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        isSelected
                          ? "border-indigo-500/60 bg-indigo-500/10"
                          : "border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700 hover:bg-zinc-900/80"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <ActionBadge action={item.recommended_action} />
                          <OutcomeStatusBadge status={item.outcome_status} />
                        </div>
                        <span className="text-[11px] text-zinc-500">
                          {formatShortDate(item.created_at)}
                        </span>
                      </div>

                      <p className="mt-2 line-clamp-2 text-xs font-medium text-zinc-200">
                        {item.problem_statement}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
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
