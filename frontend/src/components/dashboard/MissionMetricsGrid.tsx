import {
  Bot,
  BookOpen,
  CheckCircle2,
  Code2,
  GitBranch,
} from "lucide-react";
import type { ExperienceTypeCounts } from "../../types/api";

export interface DashboardMetricsData {
  totalExperiences: number | null;
  experiencesError: boolean;
  experiencesByType: ExperienceTypeCounts | null;
  verifiedExperiences: number | null;
  verifiedError: boolean;
  agentRunsTotal: number | null;
  agentRunsError: boolean;
  provenOutcomesTotal: number | null;
  linkedRepositories: number | null;
  linkedRepositoriesError: boolean;
  totalProjects: number | null;
  indexedFilesTotal: number | null;
  indexedChunksTotal: number | null;
  indexedCodePartialScope: boolean;
  indexedCodeError: boolean;
  loading: boolean;
}

interface MissionMetricsGridProps {
  metrics: DashboardMetricsData;
}

function MetricValue({
  loading,
  error,
  value,
}: {
  loading: boolean;
  error: boolean;
  value: number | null;
}) {
  if (loading && value === null && !error) {
    return (
      <div
        aria-label="Loading metric"
        className="mt-2 h-8 w-16 animate-pulse rounded bg-zinc-800"
      />
    );
  }
  if (error || value === null) {
    return (
      <p className="mt-2 text-lg font-medium text-amber-300/90">Unavailable</p>
    );
  }
  return (
    <p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-100">
      {value.toLocaleString()}
    </p>
  );
}

function formatTypeSummary(counts: ExperienceTypeCounts | null): string {
  if (!counts) {
    return "Captured across your projects";
  }
  const parts = [
    counts.solution > 0 ? `${counts.solution} solution` : null,
    counts.bug > 0 ? `${counts.bug} bug` : null,
    counts.decision > 0 ? `${counts.decision} decision` : null,
    counts.implementation > 0 ? `${counts.implementation} impl` : null,
    counts.limitation > 0 ? `${counts.limitation} limit` : null,
  ].filter(Boolean);

  return parts.length > 0
    ? parts.slice(0, 3).join(" · ")
    : "No memories recorded yet";
}

export function MissionMetricsGrid({ metrics }: MissionMetricsGridProps) {
  return (
    <section aria-label="Engineering Memory Key Metrics" className="space-y-2.5">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {/* Total Engineering Memories */}
        <article className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Total Memories
            </p>
            <BookOpen className="h-4 w-4 shrink-0 text-indigo-400" aria-hidden="true" />
          </div>
          <MetricValue
            loading={metrics.loading}
            error={metrics.experiencesError}
            value={metrics.totalExperiences}
          />
          <p className="mt-1.5 text-xs text-zinc-500">
            {metrics.experiencesError
              ? "Dashboard summary request failed"
              : formatTypeSummary(metrics.experiencesByType)}
          </p>
        </article>

        {/* Verified / Proven Experiences */}
        <article className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Verified Experiences
            </p>
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-emerald-400"
              aria-hidden="true"
            />
          </div>
          <MetricValue
            loading={metrics.loading}
            error={metrics.verifiedError}
            value={metrics.verifiedExperiences}
          />
          <p className="mt-1.5 text-xs text-zinc-500">
            {metrics.verifiedError
              ? "Verification count unavailable"
              : metrics.provenOutcomesTotal !== null
                ? `${metrics.provenOutcomesTotal} proven agent outcome${metrics.provenOutcomesTotal === 1 ? "" : "s"}`
                : "Confirmed verified memories only"}
          </p>
        </article>

        {/* AI Agent Runs */}
        <article className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              AI Agent Runs
            </p>
            <Bot className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          </div>
          <MetricValue
            loading={metrics.loading}
            error={metrics.agentRunsError}
            value={metrics.agentRunsTotal}
          />
          <p className="mt-1.5 text-xs text-zinc-500">
            {metrics.agentRunsError
              ? "Agent run history unavailable"
              : "REUSE / ADAPT / CREATE analyses"}
          </p>
        </article>

        {/* Linked GitHub Repositories */}
        <article className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Linked Repos
            </p>
            <GitBranch
              className="h-4 w-4 shrink-0 text-sky-400"
              aria-hidden="true"
            />
          </div>
          <MetricValue
            loading={metrics.loading}
            error={metrics.linkedRepositoriesError}
            value={metrics.linkedRepositories}
          />
          <p className="mt-1.5 text-xs text-zinc-500">
            {metrics.linkedRepositoriesError
              ? "Repository link count unavailable"
              : metrics.totalProjects !== null
                ? `Across ${metrics.totalProjects} owned project${metrics.totalProjects === 1 ? "" : "s"}`
                : "Read-only GitHub links"}
          </p>
        </article>

        {/* Indexed Repository Code (Files vs Chunks clearly separated) */}
        <article className="rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Indexed Code
            </p>
            <Code2
              className="h-4 w-4 shrink-0 text-cyan-400"
              aria-hidden="true"
            />
          </div>
          {metrics.loading &&
          metrics.indexedFilesTotal === null &&
          !metrics.indexedCodeError ? (
            <div
              aria-label="Loading indexed code metrics"
              className="mt-2 h-8 w-24 animate-pulse rounded bg-zinc-800"
            />
          ) : metrics.indexedCodeError ||
            metrics.indexedFilesTotal === null ||
            metrics.indexedChunksTotal === null ? (
            <p className="mt-2 text-lg font-medium text-amber-300/90">
              Unavailable
            </p>
          ) : (
            <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-2xl font-semibold tracking-tight text-zinc-100">
                {metrics.indexedFilesTotal.toLocaleString()}
              </span>
              <span className="text-xs font-medium text-zinc-400">files</span>
              <span className="text-zinc-600" aria-hidden="true">
                ·
              </span>
              <span className="text-sm font-semibold text-cyan-300">
                {metrics.indexedChunksTotal.toLocaleString()}
              </span>
              <span className="text-xs text-zinc-400">chunks</span>
            </div>
          )}
          <p className="mt-1.5 text-xs text-zinc-500">
            {metrics.indexedCodeError
              ? "Project index counts unavailable"
              : metrics.indexedCodePartialScope
                ? "Summed across loaded projects"
                : metrics.indexedFilesTotal === 0
                  ? "Link & index a repository to enable code search"
                  : "FTS5 searchable repository code"}
          </p>
        </article>
      </div>
    </section>
  );
}
