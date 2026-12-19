import { useEffect } from "react";
import {
  Calendar,
  Code2,
  ExternalLink,
  FolderGit2,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import type { Experience } from "../../types/api";
import { recordRecentItem } from "../../utils/recentHistory";
import { extractRecordedOutcome } from "../../utils/statusLabels";
import { Breadcrumbs } from "../ui/Breadcrumbs";
import {
  ExperienceTypeBadge,
  HindsightSyncBadge,
  RecordedOutcomeBadge,
  VerificationStatusBadge,
} from "../ui/ExperienceBadges";

interface ExperienceDetailModalProps {
  experience: Experience | null;
  isSyncing?: boolean;
  onClose: () => void;
  onEdit: (experience: Experience) => void;
  onDelete: (experience: Experience) => void;
  onRetrySync?: (experience: Experience) => void;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString();
}

export function ExperienceDetailModal({
  experience,
  isSyncing = false,
  onClose,
  onEdit,
  onDelete,
  onRetrySync,
}: ExperienceDetailModalProps) {
  const { user } = useAuth();

  useEffect(() => {
    if (!experience || !user?.id) {
      return;
    }
    recordRecentItem(user.id, {
      id: `memory:${experience.id}`,
      type: "memory",
      title: experience.title,
      subtitle: experience.project_name,
      breadcrumb: `Engineering Memories → ${experience.project_name} → ${experience.title}`,
      href: `/memories?experienceId=${encodeURIComponent(experience.id)}`,
    });
  }, [experience, user?.id]);

  if (!experience) {
    return null;
  }

  const recordedOutcome = extractRecordedOutcome(experience);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exp-detail-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-800 bg-[#10131a] p-6 shadow-xl">
        <div className="mb-3">
          <Breadcrumbs
            items={[
              {
                label: "Engineering Memories",
                to: "/memories",
              },
              {
                label: experience.project_name,
                to: `/projects/${experience.project_id}`,
              },
              { label: experience.title },
            ]}
          />
        </div>
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <ExperienceTypeBadge type={experience.experience_type} />
              <VerificationStatusBadge status={experience.verification_status} />
              {recordedOutcome ? (
                <RecordedOutcomeBadge outcome={recordedOutcome} />
              ) : null}
              <HindsightSyncBadge status={experience.hindsight_sync_status} />
              <Link
                to={`/projects/${experience.project_id}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-600 hover:text-zinc-100"
              >
                <FolderGit2 className="h-3 w-3 text-indigo-400" />
                {experience.project_name}
              </Link>
            </div>
            <h2
              id="exp-detail-title"
              className="text-lg font-semibold text-zinc-100"
            >
              {experience.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Close details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5 text-sm">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Description
            </h3>
            <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-zinc-200">
              {experience.description}
            </p>
          </div>

          {experience.problem_context ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Problem / Context
              </h3>
              <p className="mt-1.5 whitespace-pre-wrap rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-3.5 leading-relaxed text-zinc-300">
                {experience.problem_context}
              </p>
            </div>
          ) : null}

          {experience.implementation_details ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Approach / Implementation Details
              </h3>
              <p className="mt-1.5 whitespace-pre-wrap rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-3.5 leading-relaxed text-zinc-300">
                {experience.implementation_details}
              </p>
            </div>
          ) : null}

          {experience.resolution ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Outcome / Verification Notes
              </h3>
              <p className="mt-1.5 whitespace-pre-wrap rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3.5 leading-relaxed text-zinc-200">
                {experience.resolution}
              </p>
            </div>
          ) : null}

          {experience.technologies.length > 0 ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Technologies
              </h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {experience.technologies.map((tech) => (
                  <span
                    key={tech}
                    className="rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-0.5 font-mono text-xs text-zinc-300"
                  >
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {experience.source_ref || experience.source_url ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3.5 py-2.5 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <Code2 className="h-4 w-4 shrink-0 text-indigo-400" />
                <span className="text-zinc-400">
                  Source{experience.source_type ? ` (${experience.source_type})` : ""}:
                </span>
                <code className="break-all font-mono text-zinc-200">
                  {experience.source_ref || experience.source_url}
                </code>
              </div>
              {experience.source_url &&
              experience.source_url.startsWith("https://") ? (
                <a
                  href={experience.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 text-indigo-300 hover:text-indigo-200"
                >
                  Open Source
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>
          ) : null}

          {experience.hindsight_sync_status === "failed" &&
          experience.hindsight_sync_error ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              <span className="font-medium">Hindsight sync error: </span>
              {experience.hindsight_sync_error}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-4 border-t border-zinc-800/80 pt-4 text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              Created {formatDateTime(experience.created_at)}
            </span>
            <span>Updated {formatDateTime(experience.updated_at)}</span>
            {experience.hindsight_synced_at ? (
              <span>
                Hindsight synced {formatDateTime(experience.hindsight_synced_at)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-4">
          <button
            type="button"
            onClick={() => {
              onClose();
              onDelete(experience);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {onRetrySync && experience.hindsight_sync_status !== "synced" ? (
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => onRetrySync(experience)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`}
                />
                {isSyncing ? "Syncing..." : "Retry Sync"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onEdit(experience);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Experience
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
