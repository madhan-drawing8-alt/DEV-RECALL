import { useCallback, useEffect, useState } from "react";
import { BrainCircuit, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { ExperienceDetailModal } from "../components/experiences/ExperienceDetailModal";
import { ExperienceFormModal } from "../components/experiences/ExperienceFormModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import {
  EXPERIENCE_TYPE_OPTIONS,
  ExperienceTypeBadge,
  HindsightSyncBadge,
  VerificationStatusBadge,
} from "../components/ui/ExperienceBadges";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useToast } from "../contexts/ToastContext";
import {
  createExperience,
  deleteExperience,
  fetchExperiences,
  fetchProjects,
  syncExperience,
  syncPendingExperiences,
  updateExperience,
} from "../services/api";
import type {
  Experience,
  ExperiencePayload,
  ExperienceType,
  Project,
} from "../types/api";

const PAGE_SIZE = 15;

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString();
}

export function MemoriesPage() {
  const { showToast } = useToast();

  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);

  const [projectFilter, setProjectFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState<ExperienceType | "">("");

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [isBatchSyncing, setIsBatchSyncing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<Experience | null>(null);
  const [viewingExp, setViewingExp] = useState<Experience | null>(null);
  const [deletingExp, setDeletingExp] = useState<Experience | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadData = useCallback(
    async (targetPage: number) => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const [expResp, projResp] = await Promise.all([
          fetchExperiences({
            projectId: projectFilter || undefined,
            experienceType: typeFilter,
            page: targetPage,
            pageSize: PAGE_SIZE,
          }),
          fetchProjects(1, 100),
        ]);
        setExperiences(expResp.items);
        setTotal(expResp.total);
        setPage(expResp.page);
        setProjects(projResp.items);
      } catch (error) {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Failed to load engineering experiences.",
        );
      } finally {
        setIsLoading(false);
      }
    },
    [projectFilter, typeFilter],
  );

  useEffect(() => {
    void loadData(page);
  }, [loadData, page]);

  const handleFilterChange = (
    nextProjectId: string,
    nextType: ExperienceType | "",
  ) => {
    setProjectFilter(nextProjectId);
    setTypeFilter(nextType);
    setPage(1);
  };

  const handleSaveExperience = async (payload: ExperiencePayload) => {
    if (editingExp) {
      const updated = await updateExperience(editingExp.id, payload);
      showToast(
        updated.hindsight_sync_status === "failed"
          ? "Saved to SQLite, but Hindsight sync failed."
          : "Engineering experience updated.",
        updated.hindsight_sync_status === "failed" ? "error" : "success",
      );
    } else {
      const created = await createExperience(payload);
      showToast(
        created.hindsight_sync_status === "failed"
          ? "Saved to SQLite, but Hindsight sync failed."
          : "Engineering experience recorded.",
        created.hindsight_sync_status === "failed" ? "error" : "success",
      );
    }
    setEditingExp(null);
    await loadData(editingExp ? page : 1);
  };

  const handleRetrySync = async (exp: Experience) => {
    setSyncingId(exp.id);
    try {
      const updated = await syncExperience(exp.id);
      setExperiences((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      if (viewingExp?.id === updated.id) {
        setViewingExp(updated);
      }
      if (updated.hindsight_sync_status === "synced") {
        showToast("Synced experience to Hindsight.", "success");
      } else if (updated.hindsight_sync_status === "failed") {
        showToast(
          updated.hindsight_sync_error || "Hindsight sync failed.",
          "error",
        );
      } else {
        showToast("Hindsight integration is disabled.", "error");
      }
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to retry sync.",
        "error",
      );
    } finally {
      setSyncingId(null);
    }
  };

  const handleBatchSync = async () => {
    setIsBatchSyncing(true);
    try {
      const result = await syncPendingExperiences(projectFilter || undefined);
      if (result.disabled) {
        showToast("Hindsight integration is currently disabled.", "error");
      } else if (result.attempted === 0) {
        showToast("All experiences are already synced.", "success");
      } else if (result.failed > 0) {
        showToast(
          `Synced ${result.synced}, failed ${result.failed} of ${result.attempted} experience(s).`,
          "error",
        );
      } else {
        showToast(
          `Synced ${result.synced} pending/failed experience(s) to Hindsight.`,
          "success",
        );
      }
      await loadData(page);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Batch sync failed.",
        "error",
      );
    } finally {
      setIsBatchSyncing(false);
    }
  };

  const handleDeleteExperience = async () => {
    if (!deletingExp) {
      return;
    }
    setIsDeleting(true);
    try {
      await deleteExperience(deletingExp.id);
      showToast("Engineering experience deleted.", "success");
      const nextPage = experiences.length === 1 && page > 1 ? page - 1 : page;
      setDeletingExp(null);
      await loadData(nextPage);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to delete experience.",
        "error",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const unsyncedVisibleCount = experiences.filter(
    (exp) => exp.hindsight_sync_status !== "synced",
  ).length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Engineering Memories"
        description="Persistent record of implementations, bugs, technical decisions, limitations, and verified solutions."
        badge={
          <StatusBadge variant="info">
            {total} {total === 1 ? "record" : "records"}
          </StatusBadge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 0 ? (
              <button
                type="button"
                disabled={isBatchSyncing || isLoading}
                onClick={() => void handleBatchSync()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isBatchSyncing ? "animate-spin" : ""}`}
                />
                {isBatchSyncing
                  ? "Syncing..."
                  : unsyncedVisibleCount > 0
                    ? `Sync Pending (${unsyncedVisibleCount})`
                    : "Sync Pending"}
              </button>
            ) : null}
            <button
              type="button"
              disabled={projects.length === 0}
              onClick={() => {
                setEditingExp(null);
                setModalOpen(true);
              }}
              title={
                projects.length === 0
                  ? "Create a project first before recording an experience"
                  : undefined
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Record Experience
            </button>
          </div>
        }
      />

      <section className="flex flex-col gap-3 rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <label htmlFor="filter-exp-project" className="text-xs text-zinc-400">
              Project:
            </label>
            <select
              id="filter-exp-project"
              value={projectFilter}
              onChange={(e) => handleFilterChange(e.target.value, typeFilter)}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Projects</option>
              {projects.map((proj) => (
                <option key={proj.id} value={proj.id}>
                  {proj.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="filter-exp-type" className="text-xs text-zinc-400">
              Type:
            </label>
            <select
              id="filter-exp-type"
              value={typeFilter}
              onChange={(e) =>
                handleFilterChange(
                  projectFilter,
                  e.target.value as ExperienceType | "",
                )
              }
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Types</option>
              {EXPERIENCE_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {projectFilter || typeFilter ? (
          <button
            type="button"
            onClick={() => handleFilterChange("", "")}
            className="self-start text-xs text-indigo-400 hover:text-indigo-300 sm:self-auto"
          >
            Clear filters
          </button>
        ) : null}
      </section>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          {errorMessage}
        </div>
      ) : null}

      {isLoading ? (
        <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
          Loading engineering experiences...
        </div>
      ) : projects.length === 0 ? (
        <section className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-indigo-400">
            <BrainCircuit className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-base font-medium text-zinc-100">
            Create a project first
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-400">
            Every engineering experience belongs to a project. Create a project
            in Projects before recording your first memory.
          </p>
          <Link
            to="/projects"
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
          >
            Go to Projects
          </Link>
        </section>
      ) : experiences.length === 0 ? (
        <section className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
          <p className="text-sm font-medium text-zinc-200">
            {projectFilter || typeFilter
              ? "No engineering experiences match the selected filters."
              : "No engineering experiences recorded yet."}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Capture implementations, bug root causes, architectural decisions,
            limitations, or verified solutions.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingExp(null);
              setModalOpen(true);
            }}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Record Experience
          </button>
        </section>
      ) : (
        <>
          <div className="space-y-3">
            {experiences.map((exp) => {
              const isItemSyncing = syncingId === exp.id;
              return (
                <article
                  key={exp.id}
                  className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 transition-colors hover:border-zinc-700/80"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <ExperienceTypeBadge type={exp.experience_type} />
                        <VerificationStatusBadge
                          status={exp.verification_status}
                        />
                        <HindsightSyncBadge
                          status={exp.hindsight_sync_status}
                        />
                        <Link
                          to={`/projects/${exp.project_id}`}
                          className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                        >
                          {exp.project_name}
                        </Link>
                        <span className="text-xs text-zinc-500">
                          Updated {formatDate(exp.updated_at)}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setViewingExp(exp)}
                        className="text-left text-base font-medium text-zinc-100 hover:text-indigo-300"
                      >
                        {exp.title}
                      </button>

                      <p className="line-clamp-2 text-sm text-zinc-400">
                        {exp.description}
                      </p>

                      {exp.hindsight_sync_status === "failed" &&
                      exp.hindsight_sync_error ? (
                        <p className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200">
                          Sync error: {exp.hindsight_sync_error}
                        </p>
                      ) : null}

                      {exp.technologies.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {exp.technologies.map((tech) => (
                            <span
                              key={tech}
                              className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                            >
                              {tech}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {exp.hindsight_sync_status !== "synced" ? (
                        <button
                          type="button"
                          disabled={isItemSyncing || isBatchSyncing}
                          onClick={() => void handleRetrySync(exp)}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${isItemSyncing ? "animate-spin" : ""}`}
                          />
                          {isItemSyncing
                            ? "Syncing..."
                            : exp.hindsight_sync_status === "failed"
                              ? "Retry Sync"
                              : "Sync"}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setViewingExp(exp)}
                        className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingExp(exp);
                          setModalOpen(true);
                        }}
                        className="rounded-lg border border-zinc-700/80 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
                        aria-label={`Edit ${exp.title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingExp(exp)}
                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                        aria-label={`Delete ${exp.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-zinc-800/80 pt-4 text-xs text-zinc-400">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}

      <ExperienceFormModal
        open={modalOpen}
        projects={projects}
        defaultProjectId={projectFilter || projects[0]?.id}
        initialExperience={editingExp}
        onClose={() => {
          setModalOpen(false);
          setEditingExp(null);
        }}
        onSubmit={handleSaveExperience}
      />

      <ExperienceDetailModal
        experience={viewingExp}
        isSyncing={viewingExp !== null && syncingId === viewingExp.id}
        onClose={() => setViewingExp(null)}
        onEdit={(exp) => {
          setEditingExp(exp);
          setModalOpen(true);
        }}
        onDelete={(exp) => setDeletingExp(exp)}
        onRetrySync={(exp) => void handleRetrySync(exp)}
      />

      <ConfirmDialog
        open={deletingExp !== null}
        title="Delete Engineering Experience"
        description={
          deletingExp
            ? `Delete "${deletingExp.title}"? This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete Experience"
        isSubmitting={isDeleting}
        onConfirm={() => void handleDeleteExperience()}
        onCancel={() => setDeletingExp(null)}
      />
    </div>
  );
}
