import { useMemo, useState } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  Calendar,
  ChevronDown,
  ChevronUp,
  Code2,
  Eye,
  FileDiff,
  FolderSearch,
  GitBranch,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import type {
  AgentCodeChunkItem,
  AgentCodeEvidenceItem,
  AgentEvidenceItem,
  PullRequestAnalyzeResponse,
  PullRequestDetailResponse,
  RecallBudget,
} from "../../types/api";
import { VerificationStatusBadge } from "../ui/ExperienceBadges";
import { StatusBadge } from "../ui/StatusBadge";

interface PullRequestSummaryTabProps {
  projectId: string;
  prDetail: PullRequestDetailResponse;
  analysis: PullRequestAnalyzeResponse | null;
  isAnalyzing: boolean;
  analysisError: string | null;
  recallBudget: RecallBudget;
  allowPrivateDisclosure: boolean;
  onRecallBudgetChange: (budget: RecallBudget) => void;
  onAllowPrivateDisclosureChange: (allowed: boolean) => void;
  onAnalyze: () => void;
  onInspectFileInDiff: (filename: string) => void;
}

const EVIDENCE_TYPE_LABEL: Record<
  "hindsight_memory" | "indexed_code" | "dual" | "pr_diff_only",
  string
> = {
  hindsight_memory: "Hindsight Memory",
  indexed_code: "Indexed Code",
  dual: "Memory + Code",
  pr_diff_only: "PR Diff Only",
};

const MEMORY_RELEVANCE_META: Record<
  AgentEvidenceItem["relevance"],
  { variant: "success" | "info" | "warning"; label: string }
> = {
  direct_match: { variant: "success", label: "Direct Match" },
  partial_match: { variant: "info", label: "Partial Match" },
  cautionary: { variant: "warning", label: "Cautionary" },
};

const CODE_RELEVANCE_META: Record<
  AgentCodeEvidenceItem["relevance"],
  { variant: "success" | "info" | "neutral"; label: string }
> = {
  direct_match: { variant: "success", label: "Direct Code Match" },
  context_match: { variant: "info", label: "Implementation Context" },
  related_pattern: { variant: "neutral", label: "Related Pattern" },
};

function formatDateTime(iso: string | null): string | null {
  if (!iso) {
    return null;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString();
}

export function PullRequestSummaryTab({
  projectId,
  prDetail,
  analysis,
  isAnalyzing,
  analysisError,
  recallBudget,
  allowPrivateDisclosure,
  onRecallBudgetChange,
  onAllowPrivateDisclosureChange,
  onAnalyze,
  onInspectFileInDiff,
}: PullRequestSummaryTabProps) {
  const [bodyExpanded, setBodyExpanded] = useState(false);
  const [evidenceTab, setEvidenceTab] = useState<"memories" | "code">(
    "memories",
  );
  const [showUncitedMemories, setShowUncitedMemories] = useState(false);
  const [expandedChunkIds, setExpandedChunkIds] = useState<
    Record<string, boolean>
  >({});

  const changedFileSet = useMemo(
    () => new Set(prDetail.changed_files.map((f) => f.filename)),
    [prDetail.changed_files],
  );

  const recalledScoreMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of analysis?.recalled_experiences ?? []) {
      if (typeof item.score === "number") {
        map.set(item.experience.id, item.score);
      }
    }
    return map;
  }, [analysis?.recalled_experiences]);

  const citedMemoryIds = useMemo(
    () => new Set((analysis?.memory_evidence ?? []).map((m) => m.experience_id)),
    [analysis?.memory_evidence],
  );

  const uncitedMemories = useMemo(
    () =>
      (analysis?.recalled_experiences ?? []).filter(
        (item) => !citedMemoryIds.has(item.experience.id),
      ),
    [analysis?.recalled_experiences, citedMemoryIds],
  );

  const chunkMap = useMemo(() => {
    const map = new Map<string, AgentCodeChunkItem>();
    for (const chunk of analysis?.retrieved_code_chunks ?? []) {
      map.set(chunk.chunk_id, chunk);
    }
    return map;
  }, [analysis?.retrieved_code_chunks]);

  const toggleChunk = (chunkId: string) => {
    setExpandedChunkIds((prev) => ({
      ...prev,
      [chunkId]: !prev[chunkId],
    }));
  };

  const bodyText = prDetail.body?.trim() ?? "";
  const isLongBody = bodyText.length > 420 || bodyText.split("\n").length > 8;
  const createdLabel = formatDateTime(prDetail.created_at);
  const updatedLabel = formatDateTime(prDetail.updated_at);
  const mergedLabel = formatDateTime(prDetail.merged_at);

  return (
    <div className="space-y-4">
      {/* GitHub PR Metadata & Description Card (Clearly Separated from AI) */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge variant="neutral">GitHub PR Metadata</StatusBadge>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Description &amp; Context
            </h3>
          </div>
          {prDetail.is_private ? (
            <StatusBadge variant="warning">
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3" />
                Private Repo
              </span>
            </StatusBadge>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-2.5 text-xs text-zinc-300 sm:grid-cols-2">
          <div className="flex items-center gap-2 min-w-0">
            <UserIcon className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span className="text-zinc-400">Author:</span>
            <span className="truncate font-mono text-zinc-200">
              @{prDetail.author_login}
            </span>
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <span className="text-zinc-400">Merge flow:</span>
            <span className="truncate font-mono text-zinc-200">
              {prDetail.head_ref} → {prDetail.base_ref}
            </span>
          </div>
          {createdLabel ? (
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <span className="text-zinc-400">Opened:</span>
              <span className="truncate text-zinc-300">{createdLabel}</span>
            </div>
          ) : null}
          {mergedLabel || updatedLabel ? (
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <span className="text-zinc-400">
                {mergedLabel ? "Merged:" : "Updated:"}
              </span>
              <span className="truncate text-zinc-300">
                {mergedLabel ?? updatedLabel}
              </span>
            </div>
          ) : null}
        </div>

        {bodyText ? (
          <div className="space-y-1.5">
            <div
              className={`whitespace-pre-wrap rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs leading-relaxed text-zinc-300 ${
                isLongBody && !bodyExpanded ? "max-h-32 overflow-hidden" : ""
              }`}
            >
              {bodyText}
            </div>
            {isLongBody ? (
              <button
                type="button"
                onClick={() => setBodyExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs text-indigo-300 hover:text-indigo-200"
              >
                {bodyExpanded ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    Collapse PR description
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    Show full PR description
                  </>
                )}
              </button>
            ) : null}
          </div>
        ) : (
          <p className="rounded-lg border border-zinc-800/60 bg-zinc-950/40 p-2.5 text-xs italic text-zinc-500">
            No pull request description provided on GitHub.
          </p>
        )}
      </div>

      {/* Prominent AI Advisory Intelligence Panel */}
      <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge variant="info">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="h-3 w-3" />
                  AI-Generated Advisory
                </span>
              </StatusBadge>
              <StatusBadge variant="success">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3" />
                  Read-Only
                </span>
              </StatusBadge>
              {analysis ? (
                <span className="font-mono text-[11px] text-zinc-400">
                  {analysis.llm_provider} · {analysis.llm_model}
                </span>
              ) : null}
            </div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Engineering Memory &amp; Code Intelligence
            </h3>
            <p className="text-xs text-zinc-400">
              Compares PR #{prDetail.number} diffs against Hindsight engineering
              memories and indexed repository code. Strictly advisory — never
              writes to GitHub.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 text-xs text-zinc-300">
              <label htmlFor="pr-recall-budget" className="text-zinc-400">
                Depth:
              </label>
              <select
                id="pr-recall-budget"
                value={recallBudget}
                onChange={(e) =>
                  onRecallBudgetChange(e.target.value as RecallBudget)
                }
                disabled={isAnalyzing}
                className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              >
                <option value="low">Low</option>
                <option value="mid">Medium</option>
                <option value="high">High</option>
              </select>
            </div>

            <button
              type="button"
              disabled={isAnalyzing}
              onClick={onAnalyze}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-indigo-500 disabled:opacity-60"
            >
              {isAnalyzing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {isAnalyzing
                ? "Analyzing PR..."
                : analysis
                  ? "Re-run Analysis"
                  : "Analyze PR Intelligence"}
            </button>
          </div>
        </div>

        {prDetail.is_private ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-amber-100">
              <input
                type="checkbox"
                checked={allowPrivateDisclosure}
                onChange={(e) => onAllowPrivateDisclosureChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-amber-500/50 bg-zinc-900"
              />
              <span className="space-y-0.5">
                <span className="flex items-center gap-1.5 font-semibold">
                  <Lock className="h-3.5 w-3.5 text-amber-300" />
                  Private Repository Diff &amp; Code Disclosure Consent
                </span>
                <span className="block text-[11px] text-amber-200/90">
                  This repository is private. Allow DEVRECALL to send sanitized
                  PR diffs and matched indexed code excerpts (excluding
                  .env/secrets) to the configured LLM.
                </span>
              </span>
            </label>
          </div>
        ) : null}

        {/* Analysis Loading State */}
        {isAnalyzing ? (
          <div
            role="status"
            className="flex items-center gap-3 rounded-lg border border-indigo-500/25 bg-zinc-950/70 p-3.5 text-xs text-indigo-200"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-400" />
            <span>
              Recalling Hindsight project memories, matching indexed code
              chunks, and generating advisory review for PR #{prDetail.number}...
            </span>
          </div>
        ) : null}

        {/* Analysis Error State */}
        {analysisError ? (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span>{analysisError}</span>
            </div>
            <button
              type="button"
              onClick={onAnalyze}
              className="self-start rounded-md border border-rose-500/40 bg-rose-500/20 px-2.5 py-1 text-[11px] font-medium text-rose-100 hover:bg-rose-500/30 sm:self-auto"
            >
              Retry Analysis
            </button>
          </div>
        ) : null}

        {/* Empty Prompt Before Analysis */}
        {!analysis && !isAnalyzing && !analysisError ? (
          <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 p-4 text-xs text-zinc-400">
            Click{" "}
            <strong className="text-zinc-200">Analyze PR Intelligence</strong>{" "}
            above to surface historical risks, verified lessons from Hindsight,
            and evidence-backed suggestions for this pull request.
          </div>
        ) : null}

        {/* AI Analysis Results */}
        {analysis ? (
          <div className="space-y-3.5 pt-1">
            {analysis.code_retrieval_status === "private_consent_required" &&
            analysis.code_retrieval_notice ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                {analysis.code_retrieval_notice}
              </div>
            ) : null}

            {/* Summary & Change Focus */}
            <div className="rounded-lg border border-zinc-800/80 bg-[#10131a] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Advisory Summary
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge
                    variant={
                      analysis.historical_risks.length > 0 ? "warning" : "neutral"
                    }
                  >
                    {analysis.historical_risks.length} Risk
                    {analysis.historical_risks.length === 1 ? "" : "s"}
                  </StatusBadge>
                  <StatusBadge variant="info">
                    {analysis.suggestions.length} Suggestion
                    {analysis.suggestions.length === 1 ? "" : "s"}
                  </StatusBadge>
                </div>
              </div>

              <p className="text-sm leading-relaxed text-zinc-100">
                {analysis.summary}
              </p>

              {analysis.change_focus.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Change Focus
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {analysis.change_focus.map((item, idx) => (
                      <span
                        key={idx}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              <p className="text-[11px] text-emerald-300/90">
                {analysis.read_only_notice}
              </p>
            </div>

            {/* Risks & Recommendations Side-by-Side on XL */}
            <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
              {/* Historical Risks */}
              <div className="rounded-lg border border-zinc-800/80 bg-[#10131a] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                    Historical Risks ({analysis.historical_risks.length})
                  </div>
                </div>
                {analysis.historical_risks.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    No specific historical risks matched retrieved experiences.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {analysis.historical_risks.map((risk, idx) => {
                      const inDiff =
                        risk.related_file_path &&
                        changedFileSet.has(risk.related_file_path);
                      return (
                        <div
                          key={idx}
                          className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-1.5"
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
                          <p className="text-xs leading-relaxed text-zinc-300">
                            {risk.description}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {risk.related_file_path ? (
                              inDiff ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onInspectFileInDiff(
                                      risk.related_file_path as string,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-indigo-300 hover:text-indigo-200 hover:underline"
                                >
                                  <FileDiff className="h-3 w-3" />
                                  Inspect Diff: {risk.related_file_path}
                                </button>
                              ) : (
                                <span className="font-mono text-[11px] text-zinc-400">
                                  File: {risk.related_file_path}
                                </span>
                              )
                            ) : null}
                            {risk.related_experience_id ? (
                              <Link
                                to={`/memories?experienceId=${encodeURIComponent(risk.related_experience_id)}`}
                                className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 hover:underline"
                              >
                                <BrainCircuit className="h-3 w-3" />
                                Open Memory
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Suggestions */}
              <div className="rounded-lg border border-zinc-800/80 bg-[#10131a] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  <Sparkles className="h-4 w-4 text-indigo-400" />
                  Recommendations ({analysis.suggestions.length})
                </div>
                {analysis.suggestions.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    No additional developer recommendations emitted.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {analysis.suggestions.map((sug, idx) => {
                      const inDiff =
                        sug.file_path && changedFileSet.has(sug.file_path);
                      return (
                        <div
                          key={idx}
                          className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusBadge variant="info">
                              {EVIDENCE_TYPE_LABEL[sug.evidence_type] ??
                                sug.evidence_type}
                            </StatusBadge>
                            <span className="text-xs font-semibold text-zinc-100">
                              {sug.title}
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed text-zinc-200">
                            {sug.suggestion}
                          </p>
                          <p className="text-[11px] leading-relaxed text-zinc-400">
                            {sug.rationale}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {sug.file_path ? (
                              inDiff ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onInspectFileInDiff(sug.file_path as string)
                                  }
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-indigo-300 hover:text-indigo-200 hover:underline"
                                >
                                  <FileDiff className="h-3 w-3" />
                                  Inspect Diff: {sug.file_path}
                                </button>
                              ) : (
                                <span className="font-mono text-[11px] text-zinc-400">
                                  File: {sug.file_path}
                                </span>
                              )
                            ) : null}
                            {sug.experience_id ? (
                              <Link
                                to={`/memories?experienceId=${encodeURIComponent(sug.experience_id)}`}
                                className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 hover:underline"
                              >
                                <BrainCircuit className="h-3 w-3" />
                                Open Memory
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Unified Supporting Evidence Tabs */}
            <div className="rounded-lg border border-zinc-800/80 bg-[#10131a] p-4 space-y-3">
              <div className="flex flex-col gap-2 border-b border-zinc-800/80 pb-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Evidence &amp; Supporting Context
                </span>
                <div
                  role="tablist"
                  aria-label="PR evidence sources"
                  className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={evidenceTab === "memories"}
                    onClick={() => setEvidenceTab("memories")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      evidenceTab === "memories"
                        ? "bg-indigo-600 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <BrainCircuit className="h-3.5 w-3.5" />
                    Memories ({analysis.memory_evidence.length} cited
                    {analysis.recalled_experiences.length > 0
                      ? ` · ${analysis.recalled_experiences.length} recalled`
                      : ""}
                    )
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={evidenceTab === "code"}
                    onClick={() => setEvidenceTab("code")}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      evidenceTab === "code"
                        ? "bg-indigo-600 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    Indexed Code ({analysis.code_evidence.length} cited
                    {analysis.retrieved_code_chunks.length > 0
                      ? ` · ${analysis.retrieved_code_chunks.length} chunks`
                      : ""}
                    )
                  </button>
                </div>
              </div>

              {evidenceTab === "memories" ? (
                <div className="space-y-2.5">
                  {analysis.memory_evidence.length === 0 ? (
                    <p className="text-xs text-zinc-400">
                      No Hindsight engineering memories were cited for this PR
                      (recall status:{" "}
                      <span className="font-mono text-zinc-300">
                        {analysis.recall_status}
                      </span>
                      {analysis.recall_error ? ` — ${analysis.recall_error}` : ""}
                      ).
                    </p>
                  ) : (
                    analysis.memory_evidence.map((m) => {
                      const rel =
                        MEMORY_RELEVANCE_META[m.relevance] ??
                        MEMORY_RELEVANCE_META.partial_match;
                      const score = recalledScoreMap.get(m.experience_id);
                      return (
                        <div
                          key={m.experience_id}
                          className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusBadge variant={rel.variant}>
                                {rel.label}
                              </StatusBadge>
                              <VerificationStatusBadge
                                status={m.verification_status}
                              />
                              <span className="text-xs font-medium text-zinc-100">
                                {m.experience_title}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {typeof score === "number" ? (
                                <span className="font-mono text-[11px] text-zinc-400">
                                  score {score.toFixed(2)}
                                </span>
                              ) : null}
                              <Link
                                to={`/memories?experienceId=${encodeURIComponent(m.experience_id)}`}
                                className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 hover:underline"
                              >
                                <Eye className="h-3 w-3" />
                                Inspect Memory
                              </Link>
                            </div>
                          </div>
                          <p className="text-xs text-zinc-300">{m.rationale}</p>
                        </div>
                      );
                    })
                  )}

                  {uncitedMemories.length > 0 ? (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setShowUncitedMemories((prev) => !prev)
                        }
                        className="inline-flex items-center gap-1.5 text-xs text-indigo-300 hover:text-indigo-200"
                      >
                        {showUncitedMemories ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        {showUncitedMemories
                          ? `Hide ${uncitedMemories.length} additional recalled candidate(s)`
                          : `Show ${uncitedMemories.length} additional recalled candidate(s)`}
                      </button>

                      {showUncitedMemories ? (
                        <div className="mt-2 space-y-2">
                          {uncitedMemories.map((item) => (
                            <div
                              key={item.experience.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-zinc-950/40 p-2.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <VerificationStatusBadge
                                  status={item.experience.verification_status}
                                />
                                <span className="truncate font-medium text-zinc-200">
                                  {item.experience.title}
                                </span>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0">
                                {typeof item.score === "number" ? (
                                  <span className="font-mono text-[11px] text-zinc-400">
                                    score {item.score.toFixed(2)}
                                  </span>
                                ) : null}
                                <Link
                                  to={`/memories?experienceId=${encodeURIComponent(item.experience.id)}`}
                                  className="text-[11px] text-indigo-300 hover:underline"
                                >
                                  Inspect
                                </Link>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {analysis.code_evidence.length === 0 ? (
                    <p className="text-xs text-zinc-400">
                      No indexed code chunks were cited (status:{" "}
                      <span className="font-mono text-zinc-300">
                        {analysis.code_retrieval_status}
                      </span>
                      {analysis.code_retrieval_notice
                        ? ` — ${analysis.code_retrieval_notice}`
                        : ""}
                      ).
                    </p>
                  ) : (
                    analysis.code_evidence.map((c) => {
                      const rel =
                        CODE_RELEVANCE_META[c.relevance] ??
                        CODE_RELEVANCE_META.context_match;
                      const chunk = chunkMap.get(c.chunk_id);
                      const isExpanded = Boolean(expandedChunkIds[c.chunk_id]);
                      const explorerUrl = `/projects/${projectId}/repository?path=${encodeURIComponent(c.file_path)}&ref=${encodeURIComponent(c.branch)}&startLine=${c.start_line}&endLine=${c.end_line}`;

                      return (
                        <div
                          key={c.chunk_id}
                          className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <StatusBadge variant={rel.variant}>
                                {rel.label}
                              </StatusBadge>
                              <span className="break-all font-mono text-[11px] text-indigo-300">
                                {c.file_path} (L{c.start_line}–L{c.end_line})
                              </span>
                              {c.symbol_name ? (
                                <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                                  {c.symbol_name}
                                </span>
                              ) : null}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {chunk ? (
                                <button
                                  type="button"
                                  onClick={() => toggleChunk(c.chunk_id)}
                                  className="text-[11px] text-zinc-300 hover:text-white hover:underline"
                                >
                                  {isExpanded ? "Hide Code" : "View Snippet"}
                                </button>
                              ) : null}
                              <Link
                                to={explorerUrl}
                                className="inline-flex items-center gap-1 text-[11px] text-indigo-300 hover:text-indigo-200 hover:underline"
                              >
                                <FolderSearch className="h-3 w-3" />
                                Open File
                              </Link>
                            </div>
                          </div>

                          <p className="text-xs text-zinc-300">{c.rationale}</p>

                          {chunk && isExpanded ? (
                            <pre className="max-h-52 overflow-auto rounded-lg border border-zinc-800/80 bg-[#090b0f] p-3 font-mono text-[11px] leading-relaxed text-zinc-200">
                              <code>{chunk.content}</code>
                            </pre>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
