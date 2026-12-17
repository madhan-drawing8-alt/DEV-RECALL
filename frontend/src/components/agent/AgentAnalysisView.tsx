import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Eye,
  FileSearch,
  GitBranch,
  Link2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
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
  { variant: "success" | "warning" | "info"; label: string; summary: string }
> = {
  REUSE: {
    variant: "success",
    label: "REUSE",
    summary: "Directly apply a validated prior engineering solution.",
  },
  ADAPT: {
    variant: "warning",
    label: "ADAPT",
    summary: "Modify a related past approach for the current constraints.",
  },
  CREATE: {
    variant: "info",
    label: "CREATE",
    summary: "Design a new implementation where prior memories do not fit.",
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
    run.recalled_experiences.map((item) => [item.experience.id, item.experience]),
  );
  const verifiedCount = run.recalled_experiences.filter(
    (item) => item.experience.verification_status === "verified",
  ).length;
  const unverifiedCount = run.recalled_experiences.length - verifiedCount;

  return (
    <div className="space-y-4">
      {run.recall_status === "unavailable" ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div className="space-y-1">
            <p className="font-semibold text-amber-100">
              Hindsight Semantic Recall Unavailable
            </p>
            <p className="text-amber-200/90">
              No historical engineering memories could be retrieved during this
              run{run.recall_error ? ` (${run.recall_error})` : ""}. The
              recommendation below relies strictly on your submitted problem
              details with zero fabricated history.
            </p>
          </div>
        </div>
      ) : run.recall_status === "disabled" ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-zinc-700/80 bg-zinc-900/70 p-4 text-xs text-zinc-300"
        >
          <BrainCircuit className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
          <div className="space-y-1">
            <p className="font-semibold text-zinc-100">
              Hindsight Memory Recall Disabled
            </p>
            <p className="text-zinc-400">
              Hindsight integration is disabled in backend settings, so no prior
              memories were searched for this analysis.
            </p>
          </div>
        </div>
      ) : run.no_relevant_memories ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-4 text-xs text-indigo-200"
        >
          <FileSearch className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
          <div className="space-y-1">
            <p className="font-semibold text-indigo-100">
              No Relevant Prior Engineering Memories Found
            </p>
            <p className="text-indigo-200/90">
              Hindsight searched your authorized project memories and found no
              matching experiences. Per DEVRECALL grounding rules, action is set
              to CREATE with no fabricated references.
            </p>
          </div>
        </div>
      ) : null}

      {/* Primary Recommendation Card */}
      <section className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 pb-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <ActionBadge action={run.recommended_action} />
              <StatusBadge variant={confidenceMeta.variant}>
                {confidenceMeta.label}
              </StatusBadge>
              <OutcomeStatusBadge status={run.outcome_status} />
            </div>
            <p className="text-xs text-zinc-400">{actionMeta.summary}</p>
          </div>

          <div className="text-right font-mono text-[11px] text-zinc-500">
            <div>
              {run.llm_provider} · {run.llm_model}
            </div>
            <div>
              {run.project_name
                ? `Project: ${run.project_name}`
                : "Scope: All Authorized Projects"}
            </div>
            <div>{formatDateTime(run.created_at)}</div>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <h2 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
              Recommendation
            </h2>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
              {run.recommendation}
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
              Reasoning
            </h3>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">
              {run.reasoning}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2.5 text-xs text-zinc-300">
            <span className="font-semibold text-zinc-200">
              Confidence Basis:{" "}
            </span>
            {run.confidence_reason}
          </div>
        </div>
      </section>

      {/* Problem Understanding & Risks Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-5">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-300 uppercase">
            <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
            Problem Understanding
          </div>
          <p className="mt-2.5 text-sm leading-relaxed text-zinc-200">
            {run.problem_understanding.summary}
          </p>
          <div className="mt-3 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs">
            <div className="font-medium text-zinc-400">Core Goal</div>
            <div className="mt-0.5 text-zinc-200">
              {run.problem_understanding.core_goal}
            </div>
          </div>

          {run.problem_understanding.key_constraints.length > 0 ? (
            <div className="mt-3 space-y-1.5">
              <div className="text-xs font-medium text-zinc-400">
                Key Constraints
              </div>
              <ul className="space-y-1 text-xs text-zinc-300">
                {run.problem_understanding.key_constraints.map(
                  (constraint, idx) => (
                    <li key={`${idx}-${constraint}`} className="flex gap-2">
                      <span className="text-indigo-400">•</span>
                      <span>{constraint}</span>
                    </li>
                  ),
                )}
              </ul>
            </div>
          ) : null}

          <div className="mt-3 border-t border-zinc-800/80 pt-2.5">
            <span className="text-[11px] text-zinc-500">Recall query: </span>
            <span className="font-mono text-[11px] text-zinc-400">
              {run.problem_understanding.search_query_used}
            </span>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-5">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-300 uppercase">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
            Risks &amp; Limitations
          </div>
          {run.risks_and_limitations.length === 0 ? (
            <p className="mt-3 text-xs text-zinc-400">
              No additional caveats reported for this recommendation. Always
              review and test changes before merging.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-300">
              {run.risks_and_limitations.map((risk, idx) => (
                <li
                  key={`${idx}-${risk}`}
                  className="flex items-start gap-2 rounded-lg border border-zinc-800/70 bg-zinc-950/50 px-3 py-2"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{risk}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Grounded Evidence */}
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-300 uppercase">
            <Link2 className="h-3.5 w-3.5 text-indigo-400" />
            Grounded Evidence ({run.evidence.length})
          </div>
          <span className="text-[11px] text-zinc-500">
            Citations strictly verified against your SQLite experiences
          </span>
        </div>

        {run.evidence.length === 0 ? (
          <p className="mt-3 text-xs text-zinc-400">
            No retrieved engineering experiences were linked as supporting
            evidence for this recommendation.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {run.evidence.map((ev) => {
              const relMeta =
                RELEVANCE_META[ev.relevance] ?? RELEVANCE_META.partial_match;
              const matchedExp = recalledById.get(ev.experience_id);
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
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {isVerified ? (
                          <ShieldCheck className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-zinc-400" />
                        )}
                        <span className="text-sm font-semibold text-zinc-100">
                          {ev.experience_title}
                        </span>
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
                        <span className="text-xs text-zinc-500">
                          · {ev.project_name}
                        </span>
                      </div>
                    </div>

                    {matchedExp ? (
                      <button
                        type="button"
                        onClick={() => onInspectExperience(matchedExp)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Inspect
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
      </section>

      {/* Retrieved Past Engineering Experiences */}
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-zinc-300 uppercase">
            <BrainCircuit className="h-3.5 w-3.5 text-indigo-400" />
            Retrieved Past Engineering Experiences ({run.recalled_experiences.length})
          </div>
          {run.recalled_experiences.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <CheckCircle2 className="h-3 w-3" />
                {verifiedCount} verified
              </span>
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-400">
                {unverifiedCount} unverified / other
              </span>
            </div>
          ) : null}
        </div>

        {run.recalled_experiences.length === 0 ? (
          <p className="mt-3 text-xs text-zinc-400">
            No matching engineering experiences were recalled from Hindsight.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {run.recalled_experiences.map((item) => {
              const exp = item.experience;
              const isVerified = exp.verification_status === "verified";
              return (
                <div
                  key={exp.id}
                  className={`rounded-lg border p-3.5 ${
                    isVerified
                      ? "border-emerald-500/25 bg-zinc-950/70"
                      : "border-zinc-800/80 bg-zinc-950/50"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-zinc-100">
                          {exp.title}
                        </span>
                        {item.score !== null ? (
                          <span className="rounded border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[11px] text-indigo-300">
                            score {item.score.toFixed(2)}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ExperienceTypeBadge type={exp.experience_type} />
                        <VerificationStatusBadge
                          status={exp.verification_status}
                        />
                        <HindsightSyncBadge status={exp.hindsight_sync_status} />
                        <span className="text-xs text-zinc-500">
                          · {exp.project_name}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onInspectExperience(exp)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View Memory
                    </button>
                  </div>

                  {!isVerified ? (
                    <p className="mt-2 rounded border border-zinc-800 bg-zinc-900/70 px-2.5 py-1 text-[11px] text-zinc-400">
                      Unverified or deprecated experience — confirm applicability
                      before reusing.
                    </p>
                  ) : null}

                  <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-zinc-300">
                    {item.matched_text || exp.description}
                  </p>

                  {exp.technologies.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {exp.technologies.map((tech) => (
                        <span
                          key={tech}
                          className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
