import { FolderGit2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import type { Experience } from "../../types/api";
import { extractRecordedOutcome } from "../../utils/statusLabels";
import {
  ExperienceTypeBadge,
  HindsightSyncBadge,
  RecordedOutcomeBadge,
  VerificationStatusBadge,
} from "../ui/ExperienceBadges";
import { StatusBadge } from "../ui/StatusBadge";

interface ExperienceMemoryCardProps {
  experience: Experience;
  showProjectLink?: boolean;
  relevanceScore?: number | null;
  matchedText?: string | null;
  isSyncing?: boolean;
  disableSync?: boolean;
  viewLabel?: string;
  onView: (experience: Experience) => void;
  onEdit?: (experience: Experience) => void;
  onDelete?: (experience: Experience) => void;
  onRetrySync?: (experience: Experience) => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString();
}

export function ExperienceMemoryCard({
  experience,
  showProjectLink = true,
  relevanceScore = null,
  matchedText = null,
  isSyncing = false,
  disableSync = false,
  viewLabel = "View",
  onView,
  onEdit,
  onDelete,
  onRetrySync,
}: ExperienceMemoryCardProps) {
  const recordedOutcome = extractRecordedOutcome(experience);
  const problemText = experience.problem_context?.trim() || null;
  const descriptionText = experience.description.trim();
  const resolutionText = experience.resolution?.trim() || null;
  const matchedSnippet = matchedText?.trim() || null;

  const visibleTechs = experience.technologies.slice(0, 6);
  const remainingTechCount = Math.max(
    0,
    experience.technologies.length - visibleTechs.length,
  );

  const resolutionToneClass =
    recordedOutcome === "rejected"
      ? "border-rose-500/25 bg-rose-500/5 text-rose-100/90"
      : experience.verification_status === "verified" ||
          recordedOutcome === "successfully_tested"
        ? "border-emerald-500/25 bg-emerald-500/5 text-emerald-100/90"
        : "border-zinc-800/80 bg-zinc-950/60 text-zinc-300";

  return (
    <article className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 sm:p-5 transition-colors hover:border-zinc-700/80">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2.5">
          {/* Status, Outcome, Sync, Project, and Timestamp Badges */}
          <div className="flex flex-wrap items-center gap-1.5">
            <ExperienceTypeBadge type={experience.experience_type} />
            <VerificationStatusBadge status={experience.verification_status} />
            {recordedOutcome ? (
              <RecordedOutcomeBadge outcome={recordedOutcome} />
            ) : null}
            <HindsightSyncBadge status={experience.hindsight_sync_status} />
            {showProjectLink ? (
              <Link
                to={`/projects/${experience.project_id}`}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
              >
                <FolderGit2 className="h-3 w-3 text-indigo-400" />
                {experience.project_name}
              </Link>
            ) : null}
            {typeof relevanceScore === "number" ? (
              <StatusBadge
                variant="info"
                title="Semantic similarity score from Hindsight memory recall"
              >
                Relevance: {relevanceScore.toFixed(2)}
              </StatusBadge>
            ) : null}
            <span className="text-xs text-zinc-500">
              Updated {formatDate(experience.updated_at)}
            </span>
          </div>

          {/* Title */}
          <button
            type="button"
            onClick={() => onView(experience)}
            className="block text-left text-base font-medium text-zinc-100 hover:text-indigo-300 break-words"
          >
            {experience.title}
          </button>

          {/* Problem / Context & Summary Preview */}
          <div className="space-y-1.5 text-xs leading-relaxed">
            {problemText ? (
              <p className="line-clamp-2 text-zinc-300">
                <span className="font-semibold text-zinc-400">
                  Problem / Context:{" "}
                </span>
                {problemText}
              </p>
            ) : null}
            {descriptionText && descriptionText !== problemText ? (
              <p className="line-clamp-2 text-sm text-zinc-400">
                {descriptionText}
              </p>
            ) : null}
          </div>

          {/* Recorded Outcome / Resolution Preview (never invented when absent) */}
          {resolutionText ? (
            <div
              className={`rounded-lg border px-3 py-2 text-xs leading-relaxed ${resolutionToneClass}`}
            >
              <span className="font-semibold text-zinc-200">
                Outcome / Resolution:{" "}
              </span>
              <span className="line-clamp-2">{resolutionText}</span>
            </div>
          ) : (
            <p className="text-[11px] italic text-zinc-500">
              No outcome or resolution recorded yet.
            </p>
          )}

          {/* Optional Semantic Match Snippet */}
          {matchedSnippet &&
          matchedSnippet !== resolutionText &&
          matchedSnippet !== descriptionText ? (
            <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-400">
              <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">
                Matched context:{" "}
              </span>
              <span className="line-clamp-2">{matchedSnippet}</span>
            </div>
          ) : null}

          {/* Hindsight Sync Error (if failed) */}
          {experience.hindsight_sync_status === "failed" &&
          experience.hindsight_sync_error ? (
            <p className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200">
              Sync error: {experience.hindsight_sync_error}
            </p>
          ) : null}

          {/* Technologies */}
          {visibleTechs.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {visibleTechs.map((tech) => (
                <span
                  key={tech}
                  className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                >
                  {tech}
                </span>
              ))}
              {remainingTechCount > 0 ? (
                <span className="rounded border border-zinc-800/70 bg-zinc-950/60 px-2 py-0.5 font-mono text-[11px] text-zinc-500">
                  +{remainingTechCount} more
                </span>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onRetrySync && experience.hindsight_sync_status !== "synced" ? (
            <button
              type="button"
              disabled={isSyncing || disableSync}
              onClick={() => onRetrySync(experience)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3 w-3 ${isSyncing ? "animate-spin" : ""}`}
              />
              {isSyncing
                ? "Syncing..."
                : experience.hindsight_sync_status === "failed"
                  ? "Retry Sync"
                  : "Sync"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onView(experience)}
            className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            {viewLabel}
          </button>
          {onEdit ? (
            <button
              type="button"
              onClick={() => onEdit(experience)}
              className="rounded-lg border border-zinc-700/80 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
              aria-label={`Edit ${experience.title}`}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {onDelete ? (
            <button
              type="button"
              onClick={() => onDelete(experience)}
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
              aria-label={`Delete ${experience.title}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}
