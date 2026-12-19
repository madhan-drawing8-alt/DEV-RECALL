import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Eye,
  FileSearch,
  FolderGit2,
  GitBranch,
  Link2,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Link } from "react-router-dom";
import type {
  AgentCodeChunkItem,
  AgentCodeEvidenceItem,
  AgentEvidenceItem,
  AgentOutcomeStatus,
  AgentRunResponse,
  ConfidenceLevel,
  Experience,
  ExperienceType,
  RecommendedAction,
} from "../../types/api";
import {
  ExperienceTypeBadge,
  HindsightSyncBadge,
  VerificationStatusBadge,
} from "../ui/ExperienceBadges";
import { StatusBadge } from "../ui/StatusBadge";

const ACTION_META: Record<
  RecommendedAction,
  {
    variant: "success" | "warning" | "info";
    label: string;
    headline: string;
    cardClass: string;
  }
> = {
  REUSE: {
    variant: "success",
    label: "REUSE",
    headline: "REUSE — An existing engineering solution is suitable.",
    cardClass: "border-emerald-500/35 bg-emerald-500/5",
  },
  ADAPT: {
    variant: "warning",
    label: "ADAPT",
    headline: "ADAPT — An existing solution needs modification.",
    cardClass: "border-amber-500/35 bg-amber-500/5",
  },
  CREATE: {
    variant: "info",
    label: "CREATE",
    headline: "CREATE — No suitable existing solution was found.",
    cardClass: "border-indigo-500/35 bg-indigo-500/5",
  },
};

const CONFIDENCE_META: Record<
  ConfidenceLevel,
  { variant: "success" | "warning" | "neutral" | "error"; label: string }
> = {
  high: { variant: "success", label: "High Confidence" },
  medium: { variant: "warning", label: "Medium Confidence" },
  low: { variant: "neutral", label: "Low Confidence" },
  none: { variant: "neutral", label: "No Historical Evidence" },
};

const OUTCOME_META: Record<
  AgentOutcomeStatus,
  { variant: "neutral" | "info" | "warning" | "error" | "success"; label: string }
> = {
  pending: { variant: "neutral", label: "Outcome Pending" },
  accepted: { variant: "info", label: "Accepted" },
  modified: { variant: "warning", label: "Modified" },
  rejected: { variant: "error", label: "Rejected" },
  successfully_tested: { variant: "success", label: "Successfully Tested" },
};

const RELEVANCE_META: Record<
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

export function ActionBadge({ action }: { action: RecommendedAction }) {
  const meta = ACTION_META[action] ?? ACTION_META.CREATE;
  return <StatusBadge variant={meta.variant}>{meta.label}</StatusBadge>;
}

export function OutcomeStatusBadge({ status }: { status: AgentOutcomeStatus }) {
  const meta = OUTCOME_META[status] ?? OUTCOME_META.pending;
  return <StatusBadge variant={meta.variant}>{meta.label}</StatusBadge>;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString();
}

interface AgentAnalysisViewProps {
  run: AgentRunResponse;
  onInspectExperience: (experience: Experience) => void;
}

export function AgentAnalysisView({
  run,
  onInspectExperience,
}: AgentAnalysisViewProps) {
  const actionMeta = ACTION_META[run.recommended_action] ?? ACTION_META.CREATE;
  const confidenceMeta = CONFIDENCE_META[run.confidence] ?? CONFIDENCE_META.low;

  const recalledById = new Map(
    run.recalled_experiences.map((item) => [item.experience.id, item]),
  );
  const citedIds = new Set(run.evidence.map((ev) => ev.experience_id));
  const additionalRecalled = run.recalled_experiences.filter(
    (item) => !citedIds.has(item.experience.id),
  );
  const verifiedCount = run.recalled_experiences.filter(
    (item) => item.experience.verification_status === "verified",
  ).length;

  const retrievedCodeChunks = run.retrieved_code_chunks ?? [];
  const codeEvidence = run.code_evidence ?? [];
  const codeRetrievalStatus = run.code_retrieval_status ?? "disabled";
  const hasCodeTab = codeRetrievalStatus !== "disabled";

  const chunksById = new Map<string, AgentCodeChunkItem>(
    retrievedCodeChunks.map((chunk) => [chunk.chunk_id, chunk]),
  );
  const citedChunkIds = new Set(codeEvidence.map((item) => item.chunk_id));
  const extraCodeChunks = retrievedCodeChunks.filter(
    (chunk) => !citedChunkIds.has(chunk.chunk_id),
  );

  const [activeEvidenceTab, setActiveEvidenceTab] = useState<"memories" | "code">(
    "memories",
  );
  const [showUncitedMemories, setShowUncitedMemories] = useState(false);
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);
  const [expandedChunkIds, setExpandedChunkIds] = useState<Record<string, boolean>>(
    {},
  );

  useEffect(() => {
    const preferCode =
      hasCodeTab &&
      run.evidence.length === 0 &&
      run.recalled_experiences.length === 0 &&
      (codeEvidence.length > 0 || retrievedCodeChunks.length > 0);
    setActiveEvidenceTab(preferCode ? "code" : "memories");
    setShowUncitedMemories(false);
    setShowTechnicalDetails(false);
    setExpandedChunkIds({});
  }, [
    run.id,
    hasCodeTab,
    run.evidence.length,
    run.recalled_experiences.length,
    codeEvidence.length,
    retrievedCodeChunks.length,
  ]);

  const toggleChunkSnippet = (chunkId: string) => {
    setExpandedChunkIds((prev) => ({ ...prev, [chunkId]: !prev[chunkId] }));
  };

  return (
    <div className="space-y-4">
      {/* Grounding / Retrieval Status Notices */}
      {run.recall_status === "unavailable" ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p>
            <span className="font-semibold text-amber-100">
              Memory Recall Unavailable (Hindsight):
            </span>{" "}
            {run.recall_error ? `${run.recall_error}. ` : ""}Recommendation relies
            on submitted details with zero fabricated history.
          </p>
        </div>
      ) : run.recall_status === "disabled" ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-zinc-700/80 bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300"
        >
          <BrainCircuit className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
          <p>
            <span className="font-semibold text-zinc-100">
              Memory Recall Disabled (Hindsight):
            </span>{" "}
            No historical memories were searched for this run.
          </p>
        </div>
      ) : run.no_relevant_memories && retrievedCodeChunks.length === 0 ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-indigo-500/25 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-200"
        >
          <FileSearch className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
          <p>
            <span className="font-semibold text-indigo-100">
              No Matching Memories or Code Found:
            </span>{" "}
            Action is grounded cleanly as CREATE with zero fabricated
            references.
          </p>
        </div>
      ) : null}

      {codeRetrievalStatus === "private_consent_required" ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
        >
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <p>
            <span className="font-semibold text-amber-100">
              Private Repository Code Withheld:
            </span>{" "}
            {run.code_retrieval_notice ||
              "Private repository code was excluded because external LLM disclosure consent was not granted."}
          </p>
        </div>
      ) : null}

      {/* 1. Primary Recommendation Card (Top of Result) */}
      <section
        aria-label="Agent Recommendation"
        className={`rounded-xl border p-4 sm:p-5 ${actionMeta.cardClass}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-zinc-800/80 pb-3.5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <ActionBadge action={run.recommended_action} />
              <StatusBadge variant={confidenceMeta.variant}>
                {confidenceMeta.label}
              </StatusBadge>
              <OutcomeStatusBadge status={run.outcome_status} />
            </div>
            <h2 className="text-sm font-semibold text-zinc-100 sm:text-base">
              {actionMeta.headline}
            </h2>
          </div>

          <div className="text-left font-mono text-[11px] text-zinc-400 sm:text-right">
            <div>{run.project_name || "All Authorized Projects"}</div>
            <div className="text-zinc-500">{formatDateTime(run.created_at)}</div>
          </div>
        </div>

        <div className="mt-3.5 space-y-3">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
            {run.recommendation}
          </p>

          <div className="rounded-lg border border-zinc-800/80 bg-[#0b0e14]/80 px-3.5 py-2.5 text-xs text-zinc-300">
            <span className="font-semibold text-zinc-100">Confidence Basis: </span>
            {run.confidence_reason}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950/70 px-2 py-0.5">
              <BrainCircuit className="h-3 w-3 text-indigo-400" />
              {run.evidence.length} cited{" "}
              {run.evidence.length === 1 ? "memory" : "memories"}
              {verifiedCount > 0 ? ` (${verifiedCount} verified)` : ""}
            </span>
            {hasCodeTab ? (
              <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950/70 px-2 py-0.5">
                <Code2 className="h-3 w-3 text-emerald-400" />
                {codeEvidence.length} code{" "}
                {codeEvidence.length === 1 ? "match" : "matches"} ·{" "}
                {retrievedCodeChunks.length} chunks
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950/70 px-2 py-0.5">
              <ShieldAlert className="h-3 w-3 text-amber-400" />
              {run.risks_and_limitations.length}{" "}
              {run.risks_and_limitations.length === 1 ? "risk noted" : "risks noted"}
            </span>
          </div>
        </div>
      </section>

      {/* 2. Supporting Evidence (Memories vs Repository Code) */}
      <section
        aria-label="Supporting Evidence"
        className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4 sm:p-5"
      >
        <div className="flex flex-col gap-3 border-b border-zinc-800/80 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            <h3 className="text-xs font-semibold tracking-wider text-zinc-200 uppercase">
              Supporting Evidence
            </h3>
          </div>

          <div
            role="tablist"
            aria-label="Evidence sources"
            className="inline-flex flex-wrap gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeEvidenceTab === "memories"}
              onClick={() => setActiveEvidenceTab("memories")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                activeEvidenceTab === "memories"
                  ? "bg-indigo-500/20 text-indigo-200"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <BrainCircuit className="h-3.5 w-3.5" />
              Engineering Memories ({run.evidence.length} cited ·{" "}
              {run.recalled_experiences.length} recalled)
            </button>

            {hasCodeTab ? (
              <button
                type="button"
                role="tab"
                aria-selected={activeEvidenceTab === "code"}
                onClick={() => setActiveEvidenceTab("code")}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  activeEvidenceTab === "code"
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                Repository Code ({codeEvidence.length} cited ·{" "}
                {retrievedCodeChunks.length} chunks)
              </button>
            ) : null}
          </div>
        </div>

        {activeEvidenceTab === "memories" ? (
          <div className="mt-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
              <span>
                Source: Saved engineering memories retrieved via Hindsight
                semantic recall
              </span>
              {run.recalled_experiences.length > 0 ? (
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {verifiedCount} verified of {run.recalled_experiences.length}
                </span>
              ) : null}
            </div>

            {run.evidence.length === 0 ? (
              <p className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 px-3.5 py-4 text-xs text-zinc-400">
                No engineering memories were cited as evidence for this
                recommendation.
              </p>
            ) : (
              <div className="space-y-2.5">
                {run.evidence.map((ev) => {
                  const relMeta =
                    RELEVANCE_META[ev.relevance] ?? RELEVANCE_META.partial_match;
                  const recalledItem = recalledById.get(ev.experience_id);
                  const matchedExp = recalledItem?.experience;
                  const isVerified = ev.verification_status === "verified";

                  return (
                    <div
                      key={ev.experience_id}
                      className={`rounded-lg border p-3.5 ${
                        isVerified
                          ? "border-emerald-500/25 bg-emerald-500/5"
                          : "border-zinc-800/80 bg-zinc-950/60"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isVerified ? (
                              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            ) : (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                            )}
                            <span className="text-sm font-semibold text-zinc-100">
                              {ev.experience_title}
                            </span>
                            {recalledItem?.score !== null &&
                            recalledItem?.score !== undefined ? (
                              <span className="rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                                score {recalledItem.score.toFixed(2)}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge variant={relMeta.variant}>
                              {relMeta.label}
                            </StatusBadge>
                            <ExperienceTypeBadge
                              type={ev.experience_type as ExperienceType}
                            />
                            <VerificationStatusBadge
                              status={ev.verification_status}
                            />
                            {matchedExp ? (
                              <HindsightSyncBadge
                                status={matchedExp.hindsight_sync_status}
                              />
                            ) : null}
                            <span className="text-xs text-zinc-500">
                              · {ev.project_name}
                            </span>
                          </div>
                        </div>

                        {matchedExp ? (
                          <button
                            type="button"
                            onClick={() => onInspectExperience(matchedExp)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Inspect Memory
                          </button>
                        ) : null}
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                        {ev.rationale}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {additionalRecalled.length > 0 ? (
              <div className="pt-1">
                <button
                  type="button"
                  aria-expanded={showUncitedMemories}
                  onClick={() => setShowUncitedMemories((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
                >
                  {showUncitedMemories ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                  {showUncitedMemories
                    ? "Hide uncited recalled candidates"
                    : `Show ${additionalRecalled.length} additional recalled candidate(s)`}
                </button>

                {showUncitedMemories ? (
                  <div className="mt-2.5 space-y-2">
                    {additionalRecalled.map((item) => {
                      const exp = item.experience;
                      return (
                        <div
                          key={exp.id}
                          className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-semibold text-zinc-100">
                                  {exp.title}
                                </span>
                                {item.score !== null ? (
                                  <span className="rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                                    score {item.score.toFixed(2)}
                                  </span>
                                ) : null}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <ExperienceTypeBadge type={exp.experience_type} />
                                <VerificationStatusBadge
                                  status={exp.verification_status}
                                />
                                <span className="text-[11px] text-zinc-500">
                                  · {exp.project_name}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => onInspectExperience(exp)}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
                            >
                              <Eye className="h-3 w-3" />
                              View
                            </button>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-xs text-zinc-400">
                            {item.matched_text || exp.description}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mt-3.5 space-y-3">
            <div className="text-[11px] text-zinc-500">
              Source: Indexed repository code (SQLite FTS5, separate from
              engineering memories)
            </div>

            {codeEvidence.length > 0 ? (
              <div className="space-y-2.5">
                {codeEvidence.map((cev) => {
                  const relMeta =
                    CODE_RELEVANCE_META[cev.relevance] ??
                    CODE_RELEVANCE_META.context_match;
                  const matchedChunk = chunksById.get(cev.chunk_id);
                  const isExpanded = Boolean(expandedChunkIds[cev.chunk_id]);
                  const explorerHref = `/projects/${cev.project_id}/repository?path=${encodeURIComponent(
                    cev.file_path,
                  )}&ref=${encodeURIComponent(cev.branch)}&startLine=${
                    cev.start_line
                  }&endLine=${cev.end_line}`;

                  return (
                    <div
                      key={cev.chunk_id}
                      className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="break-all font-mono text-xs font-semibold text-indigo-300">
                              {cev.file_path}
                            </span>
                            <StatusBadge variant="neutral">
                              L{cev.start_line}–L{cev.end_line}
                            </StatusBadge>
                            {cev.symbol_name ? (
                              <StatusBadge variant="info">
                                {cev.symbol_name}
                              </StatusBadge>
                            ) : null}
                            <StatusBadge variant={relMeta.variant}>
                              {relMeta.label}
                            </StatusBadge>
                          </div>
                          <p className="text-[11px] text-zinc-400">
                            {cev.project_name} ·{" "}
                            <span className="font-mono">
                              {cev.repository_full_name}
                            </span>{" "}
                            ({cev.branch})
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {matchedChunk ? (
                            <button
                              type="button"
                              onClick={() => toggleChunkSnippet(cev.chunk_id)}
                              className="rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
                            >
                              {isExpanded ? "Hide Code" : "View Snippet"}
                            </button>
                          ) : null}
                          <Link
                            to={explorerHref}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
                          >
                            <FolderGit2 className="h-3 w-3" />
                            Open File
                          </Link>
                        </div>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                        {cev.rationale}
                      </p>

                      {matchedChunk && isExpanded ? (
                        <pre className="mt-2.5 max-h-48 overflow-auto rounded-md border border-zinc-800/80 bg-[#0b0e14] p-2.5 font-mono text-[11px] leading-relaxed text-zinc-200">
                          <code>{matchedChunk.content}</code>
                        </pre>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}

            {retrievedCodeChunks.length === 0 ? (
              <p className="rounded-lg border border-dashed border-zinc-800 bg-zinc-950/50 px-3.5 py-4 text-xs text-zinc-400">
                {run.code_retrieval_notice ||
                  "No matching indexed repository code chunks were retrieved for this query."}
              </p>
            ) : extraCodeChunks.length > 0 ? (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] font-medium text-zinc-400">
                  Additional Matched Code Chunks ({extraCodeChunks.length})
                </p>
                {extraCodeChunks.map((chunk) => {
                  const isExpanded = Boolean(expandedChunkIds[chunk.chunk_id]);
                  const explorerHref = `/projects/${chunk.project_id}/repository?path=${encodeURIComponent(
                    chunk.file_path,
                  )}&ref=${encodeURIComponent(chunk.branch)}&startLine=${
                    chunk.start_line
                  }&endLine=${chunk.end_line}`;
                  return (
                    <div
                      key={chunk.chunk_id}
                      className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="break-all font-mono text-xs font-medium text-zinc-100">
                            {chunk.file_path}
                          </span>
                          <StatusBadge variant="neutral">
                            L{chunk.start_line}–L{chunk.end_line}
                          </StatusBadge>
                          {chunk.symbol_name ? (
                            <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300">
                              {chunk.symbol_name}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleChunkSnippet(chunk.chunk_id)}
                            className="rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
                          >
                            {isExpanded ? "Hide" : "Snippet"}
                          </button>
                          <Link
                            to={explorerHref}
                            className="rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
                          >
                            Explorer
                          </Link>
                        </div>
                      </div>
                      {isExpanded ? (
                        <pre className="mt-2 max-h-44 overflow-auto rounded-md border border-zinc-800/80 bg-[#0b0e14] p-2.5 font-mono text-[11px] leading-relaxed text-zinc-200">
                          <code>{chunk.content}</code>
                        </pre>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* 3. Collapsible Technical Reasoning, Problem Understanding & Risks */}
      <section
        aria-label="Technical Reasoning and Context"
        className="rounded-xl border border-zinc-800/80 bg-zinc-900/40"
      >
        <button
          type="button"
          aria-expanded={showTechnicalDetails}
          onClick={() => setShowTechnicalDetails((prev) => !prev)}
          className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-zinc-900/70 sm:px-5"
        >
          <div className="flex min-w-0 items-center gap-2">
            <GitBranch className="h-4 w-4 shrink-0 text-indigo-400" />
            <div className="min-w-0">
              <span className="text-xs font-semibold tracking-wider text-zinc-200 uppercase">
                Technical Reasoning, Constraints &amp; Risks
              </span>
              <p className="truncate text-[11px] text-zinc-400">
                {run.problem_understanding.summary}
              </p>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300">
            {showTechnicalDetails ? "Hide Details" : "Inspect Details"}
            {showTechnicalDetails ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </span>
        </button>

        {showTechnicalDetails ? (
          <div className="space-y-4 border-t border-zinc-800/80 px-4 py-4 sm:px-5">
            <div>
              <h4 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Detailed Reasoning
              </h4>
              <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-zinc-300 sm:text-sm">
                {run.reasoning}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="space-y-2.5 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3.5 text-xs">
                <div className="font-semibold text-zinc-200">
                  Problem Understanding
                </div>
                <p className="leading-relaxed text-zinc-300">
                  {run.problem_understanding.summary}
                </p>
                <div className="border-t border-zinc-800/70 pt-2">
                  <span className="font-medium text-zinc-400">Core Goal: </span>
                  <span className="text-zinc-200">
                    {run.problem_understanding.core_goal}
                  </span>
                </div>

                {run.problem_understanding.key_constraints.length > 0 ? (
                  <ul className="space-y-1 border-t border-zinc-800/70 pt-2 text-zinc-300">
                    {run.problem_understanding.key_constraints.map(
                      (constraint, idx) => (
                        <li
                          key={`${idx}-${constraint}`}
                          className="flex gap-2"
                        >
                          <span className="text-indigo-400">•</span>
                          <span>{constraint}</span>
                        </li>
                      ),
                    )}
                  </ul>
                ) : null}

                <div className="border-t border-zinc-800/70 pt-2 font-mono text-[11px] text-zinc-500">
                  Recall query: {run.problem_understanding.search_query_used}
                </div>
              </div>

              <div className="space-y-2.5 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3.5 text-xs">
                <div className="font-semibold text-zinc-200">
                  Risks &amp; Limitations ({run.risks_and_limitations.length})
                </div>
                {run.risks_and_limitations.length === 0 ? (
                  <p className="text-zinc-400">
                    No additional caveats reported. Always review and test
                    changes before applying.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-zinc-300">
                    {run.risks_and_limitations.map((risk, idx) => (
                      <li
                        key={`${idx}-${risk}`}
                        className="flex items-start gap-2"
                      >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span>{risk}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="border-t border-zinc-800/70 pt-2 font-mono text-[11px] text-zinc-500">
                  Model: {run.llm_provider} · {run.llm_model}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
