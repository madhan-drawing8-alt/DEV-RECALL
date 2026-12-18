import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  BrainCircuit,
  Calendar,
  Database,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Link2,
  Link2Off,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search as SearchIcon,
  ShieldCheck,
  Trash2,
  Unlock,
} from "lucide-react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ExperienceDetailModal } from "../components/experiences/ExperienceDetailModal";
import { ExperienceFormModal } from "../components/experiences/ExperienceFormModal";
import { GitHubRepositoryPickerModal } from "../components/github/GitHubRepositoryPickerModal";
import { ProjectFormModal } from "../components/projects/ProjectFormModal";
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
  deleteProject,
  fetchExperiences,
  fetchProject,
  linkProjectRepository,
  syncExperience,
  syncProjectCodeIndex,
  unlinkProjectRepository,
  updateExperience,
  updateProject,
} from "../services/api";
import type {
  CodeIndexSyncResponse,
  Experience,
  ExperiencePayload,
  ExperienceType,
  GitHubRepositoryItem,
  Project,
  ProjectPayload,
} from "../types/api";

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString();
}

export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [project, setProject] = useState<Project | null>(null);
  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [typeFilter, setTypeFilter] = useState<ExperienceType | "">("");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [editProjectOpen, setEditProjectOpen] = useState(false);
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false);
  const [isDeletingProject, setIsDeletingProject] = useState(false);

  const [expModalOpen, setExpModalOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<Experience | null>(null);
  const [viewingExp, setViewingExp] = useState<Experience | null>(null);
  const [deletingExp, setDeletingExp] = useState<Experience | null>(null);
  const [isDeletingExp, setIsDeletingExp] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const [repoPickerOpen, setRepoPickerOpen] = useState(false);
  const [unlinkDialogOpen, setUnlinkDialogOpen] = useState(false);
  const [isUnlinkingRepo, setIsUnlinkingRepo] = useState(false);
  const [isIndexingCode, setIsIndexingCode] = useState(false);
  const [codeSyncResult, setCodeSyncResult] =
    useState<CodeIndexSyncResponse | null>(null);

  const loadData = useCallback(async () => {
    if (!projectId) {
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [proj, expResponse] = await Promise.all([
        fetchProject(projectId),
        fetchExperiences({
          projectId,
          experienceType: typeFilter,
          pageSize: 50,
        }),
      ]);
      setProject(proj);
      setExperiences(expResponse.items);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to load project.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [projectId, typeFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUpdateProject = async (payload: ProjectPayload) => {
    if (!project) {
      return;
    }
    const updated = await updateProject(project.id, payload);
    setProject(updated);
    showToast("Project updated.", "success");
  };

  const handleDeleteProject = async () => {
    if (!project) {
      return;
    }
    setIsDeletingProject(true);
    try {
      await deleteProject(project.id);
      showToast(`Deleted project "${project.name}".`, "success");
      navigate("/projects", { replace: true });
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to delete project.",
        "error",
      );
    } finally {
      setIsDeletingProject(false);
    }
  };

  const handleSaveExperience = async (payload: ExperiencePayload) => {
    if (editingExp) {
      await updateExperience(editingExp.id, payload);
      showToast("Engineering experience updated.", "success");
    } else {
      await createExperience(payload);
      showToast("Engineering experience recorded.", "success");
    }
    setEditingExp(null);
    await loadData();
  };

  const handleDeleteExperience = async () => {
    if (!deletingExp) {
      return;
    }
    setIsDeletingExp(true);
    try {
      await deleteExperience(deletingExp.id);
      showToast("Engineering experience deleted.", "success");
      setDeletingExp(null);
      await loadData();
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to delete experience.",
        "error",
      );
    } finally {
      setIsDeletingExp(false);
    }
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
      } else {
        showToast(
          updated.hindsight_sync_error || "Hindsight sync failed.",
          "error",
        );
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

  const handleLinkRepository = async (repo: GitHubRepositoryItem) => {
    if (!project) {
      return;
    }
    const link = await linkProjectRepository(project.id, {
      installation_id: repo.installation_id,
      github_repo_id: repo.github_repo_id,
    });
    setProject((prev) => (prev ? { ...prev, github_link: link } : prev));
    showToast(`Linked ${link.full_name} to "${project.name}".`, "success");
  };

  const handleUnlinkRepository = async () => {
    if (!project || !project.github_link) {
      return;
    }
    setIsUnlinkingRepo(true);
    try {
      const removedName = project.github_link.full_name;
      await unlinkProjectRepository(project.id);
      setProject((prev) => (prev ? { ...prev, github_link: null } : prev));
      setUnlinkDialogOpen(false);
      showToast(
        `Unlinked ${removedName}. Project experiences and Hindsight memories were preserved.`,
        "success",
      );
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : "Failed to unlink GitHub repository.",
        "error",
      );
    } finally {
      setIsUnlinkingRepo(false);
    }
  };

  const handleSyncCodeIndex = async (fullReindex: boolean) => {
    if (!project || !project.github_link) {
      return;
    }
    setIsIndexingCode(true);
    try {
      const summary = await syncProjectCodeIndex(project.id, {
        full_reindex: fullReindex,
      });
      setCodeSyncResult(summary);
      const refreshed = await fetchProject(project.id);
      setProject(refreshed);
      if (summary.status === "indexed") {
        showToast(
          `Indexed ${summary.files_indexed} file(s) (${summary.files_unchanged} unchanged, ${summary.total_indexed_chunks} total chunks).`,
          "success",
        );
      } else {
        showToast(
          summary.last_error || "Code indexing finished with warnings.",
          "error",
        );
      }
    } catch (error) {
      const refreshed = await fetchProject(project.id).catch(() => null);
      if (refreshed) {
        setProject(refreshed);
      }
      showToast(
        error instanceof Error
          ? error.message
          : "Failed to synchronize repository code index.",
        "error",
      );
    } finally {
      setIsIndexingCode(false);
    }
  };

  if (isLoading && !project) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
        Loading project details...
      </div>
    );
  }

  if (errorMessage && !project) {
    return (
      <div className="space-y-4">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Projects
        </Link>
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-200"
        >
          {errorMessage}
        </div>
      </div>
    );
  }

  if (!project) {
    return null;
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Projects
        </Link>
      </div>

      <PageHeader
        title={project.name}
        description={
          project.description || "No project description provided."
        }
        badge={
          <StatusBadge variant="info">
            {project.experience_count}{" "}
            {project.experience_count === 1 ? "experience" : "experiences"}
          </StatusBadge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setEditProjectOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => setDeleteProjectOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingExp(null);
                setExpModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Experience
            </button>
          </div>
        }
      />

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {project.technologies.length > 0 ? (
              project.technologies.map((tech) => (
                <span
                  key={tech}
                  className="rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-0.5 font-mono text-xs text-zinc-300"
                >
                  {tech}
                </span>
              ))
            ) : (
              <span className="text-xs text-zinc-500">
                No technologies listed
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
            {project.repository_url ? (
              <a
                href={project.repository_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 font-mono text-indigo-400 hover:text-indigo-300"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Repository
              </a>
            ) : null}
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-zinc-500" />
              Created {formatDate(project.created_at)}
            </span>
            <span>Updated {formatDate(project.updated_at)}</span>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <FolderGit2 className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Linked GitHub Repository
              </h2>
              {project.github_link ? (
                <StatusBadge variant="success">Read-Only Linked</StatusBadge>
              ) : (
                <StatusBadge variant="neutral">Not Linked</StatusBadge>
              )}
            </div>

            {project.github_link ? (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`https://github.com/${project.github_link.full_name}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 font-mono text-sm font-medium text-indigo-300 hover:text-indigo-200"
                  >
                    {project.github_link.full_name}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <StatusBadge
                    variant={
                      project.github_link.is_private ? "warning" : "neutral"
                    }
                  >
                    {project.github_link.is_private ? (
                      <span className="inline-flex items-center gap-1">
                        <Lock className="h-3 w-3" />
                        Private
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <Unlock className="h-3 w-3" />
                        Public
                      </span>
                    )}
                  </StatusBadge>
                  {project.github_link.default_branch ? (
                    <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                      <GitBranch className="h-3 w-3 text-zinc-500" />
                      {project.github_link.default_branch}
                    </span>
                  ) : null}
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                    <ShieldCheck className="h-3 w-3" />
                    Pull Only
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  Installation #{project.github_link.installation_id} · Index
                  status:{" "}
                  <span className="font-mono text-zinc-300">
                    {project.github_link.index_status}
                  </span>
                  {project.github_link.indexed_files_count ? (
                    <>
                      {" "}
                      · {project.github_link.indexed_files_count} files /{" "}
                      {project.github_link.indexed_chunks_count ?? 0} chunks
                    </>
                  ) : null}
                  {project.github_link.last_indexed_sha ? (
                    <>
                      {" "}
                      ·{" "}
                      <span className="font-mono">
                        {project.github_link.last_indexed_sha.slice(0, 7)}
                      </span>
                    </>
                  ) : null}{" "}
                  · Linked {formatDate(project.github_link.created_at)}
                </p>

                {codeSyncResult ? (
                  <p className="text-[11px] text-emerald-300/90">
                    Last sync ({codeSyncResult.branch}):{" "}
                    {codeSyncResult.files_indexed} indexed,{" "}
                    {codeSyncResult.files_unchanged} unchanged,{" "}
                    {codeSyncResult.files_skipped} excluded/skipped,{" "}
                    {codeSyncResult.files_deleted} deleted
                    {codeSyncResult.truncated ? " (run cap reached)" : ""}.
                  </p>
                ) : null}

                {project.github_link.last_error ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
                  >
                    Last index warning: {project.github_link.last_error}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-zinc-400">
                Attach one authorized read-only GitHub repository to enable
                repository exploration and code intelligence for this project.
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {project.github_link ? (
              <>
                <button
                  type="button"
                  disabled={isIndexingCode}
                  onClick={() => void handleSyncCodeIndex(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-600/30 disabled:opacity-60"
                >
                  <Database
                    className={`h-3.5 w-3.5 ${isIndexingCode ? "animate-pulse" : ""}`}
                  />
                  {isIndexingCode
                    ? "Indexing..."
                    : project.github_link.index_status === "never_indexed"
                      ? "Index Code"
                      : "Sync Index"}
                </button>
                {project.github_link.index_status !== "never_indexed" ? (
                  <button
                    type="button"
                    disabled={isIndexingCode}
                    onClick={() => void handleSyncCodeIndex(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isIndexingCode ? "animate-spin" : ""}`}
                    />
                    Full Re-index
                  </button>
                ) : null}
                {(project.github_link.indexed_chunks_count ?? 0) > 0 ? (
                  <Link
                    to={`/search?mode=code&projectId=${project.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    <SearchIcon className="h-3.5 w-3.5" />
                    Search Code
                  </Link>
                ) : null}
                <Link
                  to={`/projects/${project.id}/repository`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/90 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  <FolderGit2 className="h-3.5 w-3.5" />
                  Explore Repository
                </Link>
                <Link
                  to={`/projects/${project.id}/pull-requests`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                >
                  <GitPullRequest className="h-3.5 w-3.5" />
                  Pull Requests
                </Link>
                <button
                  type="button"
                  onClick={() => setUnlinkDialogOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  <Link2Off className="h-3.5 w-3.5" />
                  Unlink Repository
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setRepoPickerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/90 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
              >
                <Link2 className="h-3.5 w-3.5" />
                Link GitHub Repository
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Project Engineering Experiences
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="project-exp-type" className="text-xs text-zinc-400">
              Filter by type:
            </label>
            <select
              id="project-exp-type"
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as ExperienceType | "")
              }
              className="rounded-lg border border-zinc-800 bg-[#10131a] px-3 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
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

        {isLoading ? (
          <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6 text-sm text-zinc-400">
            Loading experiences...
          </div>
        ) : experiences.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-8 text-center">
            <p className="text-sm font-medium text-zinc-200">
              {typeFilter
                ? "No experiences match this type filter."
                : "No engineering experiences recorded for this project yet."}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Document bugs, technical decisions, implementations, limitations, or
              verified solutions.
            </p>
            <button
              type="button"
              onClick={() => {
                setEditingExp(null);
                setExpModalOpen(true);
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Add First Experience
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {experiences.map((exp) => (
              <article
                key={exp.id}
                className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 transition-colors hover:border-zinc-700/80"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <ExperienceTypeBadge type={exp.experience_type} />
                      <VerificationStatusBadge
                        status={exp.verification_status}
                      />
                      <HindsightSyncBadge status={exp.hindsight_sync_status} />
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

                  <div className="flex shrink-0 items-center gap-2">
                    {exp.hindsight_sync_status !== "synced" ? (
                      <button
                        type="button"
                        disabled={syncingId === exp.id}
                        onClick={() => void handleRetrySync(exp)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${syncingId === exp.id ? "animate-spin" : ""}`}
                        />
                        {syncingId === exp.id ? "Syncing..." : "Retry Sync"}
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
                        setExpModalOpen(true);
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
            ))}
          </div>
        )}
      </section>

      <ProjectFormModal
        open={editProjectOpen}
        initialProject={project}
        onClose={() => setEditProjectOpen(false)}
        onSubmit={handleUpdateProject}
      />

      <ConfirmDialog
        open={deleteProjectOpen}
        title="Delete Project"
        description={`Delete "${project.name}" and all ${project.experience_count} associated engineering experience(s)? This action cannot be undone.`}
        confirmLabel="Delete Project"
        isSubmitting={isDeletingProject}
        onConfirm={() => void handleDeleteProject()}
        onCancel={() => setDeleteProjectOpen(false)}
      />

      <ExperienceFormModal
        open={expModalOpen}
        projects={[project]}
        defaultProjectId={project.id}
        initialExperience={editingExp}
        onClose={() => {
          setExpModalOpen(false);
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
          setExpModalOpen(true);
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
        isSubmitting={isDeletingExp}
        onConfirm={() => void handleDeleteExperience()}
        onCancel={() => setDeletingExp(null)}
      />

      <GitHubRepositoryPickerModal
        open={repoPickerOpen}
        projectName={project.name}
        linkedRepoId={project.github_link?.github_repo_id ?? null}
        onSelect={handleLinkRepository}
        onClose={() => setRepoPickerOpen(false)}
      />

      <ConfirmDialog
        open={unlinkDialogOpen}
        title="Unlink GitHub Repository"
        description={
          project.github_link
            ? `Unlink "${project.github_link.full_name}" from "${project.name}"? Your project, engineering experiences, and Hindsight memories will remain intact.`
            : ""
        }
        confirmLabel="Unlink Repository"
        submittingLabel="Unlinking..."
        isSubmitting={isUnlinkingRepo}
        onConfirm={() => void handleUnlinkRepository()}
        onCancel={() => setUnlinkDialogOpen(false)}
      />
    </div>
  );
}
