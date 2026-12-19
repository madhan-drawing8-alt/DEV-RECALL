import {
  Activity,
  Bot,
  CheckCircle2,
  Code2,
  FileText,
  XCircle,
} from "lucide-react";
import { Link } from "react-router-dom";
import type {
  AgentOutcomeStatus,
  AgentRunResponse,
  Project,
  RecentExperienceSummary,
} from "../../types/api";
import { ExperienceTypeBadge } from "../ui/ExperienceBadges";
import { StatusBadge } from "../ui/StatusBadge";

interface EngineeringActivityFeedProps {
  recentExperiences: RecentExperienceSummary[];
  recentAgentRuns: AgentRunResponse[];
  projects: Project[];
  loading: boolean;
  hasPartialError: boolean;
  onSelectExperience: (experienceId: string) => void;
}

type ActivityItem =
  | {
      key: string;
      kind: "experience";
      timestamp: string;
      experience: RecentExperienceSummary;
    }
  | {
      key: string;
      kind: "agent_run";
      timestamp: string;
      run: AgentRunResponse;
    }
  | {
      key: string;
      kind: "outcome";
      timestamp: string;
      run: AgentRunResponse;
    }
  | {
      key: string;
      kind: "index";
      timestamp: string;
      project: Project;
    };

function formatDateLabel(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return isoString;
  }
  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function truncateText(text: string, maxLength: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) {
    return trimmed;
  }
  return `${trimmed.slice(0, maxLength - 3).trimEnd()}...`;
}

function outcomeBadgeConfig(status: AgentOutcomeStatus): {
  label: string;
  variant: "success" | "info" | "warning" | "error" | "neutral";
} {
  switch (status) {
    case "successfully_tested":
      return { label: "Successfully Tested", variant: "success" };
    case "accepted":
      return { label: "Accepted", variant: "info" };
    case "modified":
      return { label: "Modified", variant: "warning" };
    case "rejected":
      return { label: "Rejected", variant: "error" };
    default:
      return { label: "Pending", variant: "neutral" };
  }
}

function actionVariant(
  action: AgentRunResponse["recommended_action"],
): "success" | "warning" | "info" {
  switch (action) {
    case "REUSE":
      return "success";
    case "ADAPT":
      return "warning";
    case "CREATE":
      return "info";
  }
}

export function EngineeringActivityFeed({
  recentExperiences,
  recentAgentRuns,
  projects,
  loading,
  hasPartialError,
  onSelectExperience,
}: EngineeringActivityFeedProps) {
  const events: ActivityItem[] = [];

  for (const exp of recentExperiences) {
    events.push({
      key: `exp-${exp.id}`,
      kind: "experience",
      timestamp: exp.created_at,
      experience: exp,
    });
  }

  for (const run of recentAgentRuns) {
    events.push({
      key: `run-${run.id}`,
      kind: "agent_run",
      timestamp: run.created_at,
      run,
    });
    if (run.outcome_status !== "pending" && run.outcome_recorded_at) {
      events.push({
        key: `outcome-${run.id}`,
        kind: "outcome",
        timestamp: run.outcome_recorded_at,
        run,
      });
    }
  }

  for (const project of projects) {
    if (project.github_link?.last_indexed_at) {
      events.push({
        key: `index-${project.id}`,
        kind: "index",
        timestamp: project.github_link.last_indexed_at,
        project,
      });
    }
  }

  events.sort((a, b) => {
    const timeA = Date.parse(a.timestamp) || 0;
    const timeB = Date.parse(b.timestamp) || 0;
    return timeB - timeA;
  });

  const visibleEvents = events.slice(0, 7);

  return (
    <section
      aria-label="Recent Engineering Activity"
      className="flex flex-col rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3.5">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-zinc-100">
            Recent Engineering Activity
          </h2>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Link
            to="/memories"
            className="text-zinc-400 transition-colors hover:text-zinc-200"
          >
            Memories
          </Link>
          <span className="text-zinc-700" aria-hidden="true">
            ·
          </span>
          <Link
            to="/agent"
            className="text-zinc-400 transition-colors hover:text-zinc-200"
          >
            Agent Runs
          </Link>
        </div>
      </div>

      {hasPartialError ? (
        <p className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          Some activity feeds could not be loaded. Showing available records.
        </p>
      ) : null}

      <div className="mt-3.5 flex-1">
        {loading && visibleEvents.length === 0 ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="h-14 animate-pulse rounded-lg border border-zinc-800/60 bg-zinc-900/60"
              />
            ))}
          </div>
        ) : visibleEvents.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 bg-[#0d1016] px-4 py-8 text-center">
            <p className="text-sm font-medium text-zinc-300">
              No recent engineering activity yet
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Capture an engineering experience, run the AI Agent, or index a
              linked GitHub repository to see real timeline events here.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {visibleEvents.map((event) => {
              if (event.kind === "experience") {
                const { experience } = event;
                return (
                  <li key={event.key}>
                    <button
                      type="button"
                      onClick={() => onSelectExperience(experience.id)}
                      className="flex w-full items-start justify-between gap-3 rounded-lg border border-zinc-800/70 bg-[#0d1016] px-3.5 py-2.5 text-left transition-colors hover:border-zinc-700 hover:bg-zinc-900/90"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <FileText
                          className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-zinc-100">
                              {experience.title}
                            </span>
                            <ExperienceTypeBadge
                              type={experience.experience_type}
                            />
                          </div>
                          <p className="mt-0.5 truncate text-xs text-zinc-500">
                            Memory recorded in {experience.project_name}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                        {formatDateLabel(event.timestamp)}
                      </span>
                    </button>
                  </li>
                );
              }

              if (event.kind === "agent_run") {
                const { run } = event;
                return (
                  <li key={event.key}>
                    <Link
                      to="/agent"
                      className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800/70 bg-[#0d1016] px-3.5 py-2.5 transition-colors hover:border-zinc-700 hover:bg-zinc-900/90"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Bot
                          className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-zinc-100">
                              {truncateText(run.problem_statement, 64)}
                            </span>
                            <StatusBadge
                              variant={actionVariant(run.recommended_action)}
                            >
                              {run.recommended_action}
                            </StatusBadge>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-zinc-500">
                            AI Agent analysis ·{" "}
                            {run.project_name ?? "Workspace-wide"}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                        {formatDateLabel(event.timestamp)}
                      </span>
                    </Link>
                  </li>
                );
              }

              if (event.kind === "outcome") {
                const { run } = event;
                const badge = outcomeBadgeConfig(run.outcome_status);
                const OutcomeIcon =
                  run.outcome_status === "rejected" ? XCircle : CheckCircle2;
                const iconColor =
                  run.outcome_status === "rejected"
                    ? "text-rose-400"
                    : "text-emerald-400";

                return (
                  <li key={event.key}>
                    <Link
                      to="/agent"
                      className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800/70 bg-[#0d1016] px-3.5 py-2.5 transition-colors hover:border-zinc-700 hover:bg-zinc-900/90"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <OutcomeIcon
                          className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-zinc-100">
                              {run.outcome_experience?.title ??
                                truncateText(run.problem_statement, 58)}
                            </span>
                            <StatusBadge variant={badge.variant}>
                              {badge.label}
                            </StatusBadge>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-zinc-500">
                            Outcome recorded ·{" "}
                            {run.project_name ?? "Agent feedback"}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                        {formatDateLabel(event.timestamp)}
                      </span>
                    </Link>
                  </li>
                );
              }

              const { project } = event;
              const link = project.github_link;
              return (
                <li key={event.key}>
                  <Link
                    to={`/projects/${project.id}/repository`}
                    className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800/70 bg-[#0d1016] px-3.5 py-2.5 transition-colors hover:border-zinc-700 hover:bg-zinc-900/90"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <Code2
                        className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-medium text-zinc-100">
                            Indexed {link?.full_name ?? project.name}
                          </span>
                          <StatusBadge variant="info">
                            {link?.indexed_files_count ?? 0} files
                          </StatusBadge>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-zinc-500">
                          {link?.indexed_chunks_count ?? 0} searchable code
                          chunks · Branch{" "}
                          {link?.indexed_branch ??
                            link?.default_branch ??
                            "default"}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                      {formatDateLabel(event.timestamp)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
