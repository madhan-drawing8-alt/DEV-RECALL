import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Calendar,
  ExternalLink,
  FileCode2,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { ProjectFormModal } from "../components/projects/ProjectFormModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useToast } from "../contexts/ToastContext";
import {
  createProject,
  deleteProject,
  fetchProjects,
  updateProject,
} from "../services/api";
import type { Project, ProjectPayload } from "../types/api";

const PAGE_SIZE = 12;

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString();
}

export function ProjectsPage() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const intentParam = searchParams.get("intent");
  const intent =
    intentParam === "explorer" || intentParam === "pull-requests"
      ? intentParam
      : null;

  const [projects, setProjects] = useState<Project[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadProjects = useCallback(async (targetPage: number) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetchProjects(targetPage, PAGE_SIZE);
      setProjects(response.items);
      setTotal(response.total);
      setPage(response.page);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to load projects.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects(page);
  }, [loadProjects, page]);

  const handleSaveProject = async (payload: ProjectPayload) => {
    if (editingProject) {
      await updateProject(editingProject.id, payload);
      showToast(`Project "${payload.name}" updated.`, "success");
    } else {
      await createProject(payload);
      showToast(`Project "${payload.name}" created.`, "success");
    }
    setEditingProject(null);
    await loadProjects(editingProject ? page : 1);
  };

  const handleDeleteProject = async () => {
    if (!deletingProject) {
      return;
    }
    setIsDeleting(true);
    try {
      await deleteProject(deletingProject.id);
      showToast(`Deleted project "${deletingProject.name}".`, "success");
      const nextPage =
        projects.length === 1 && page > 1 ? page - 1 : page;
      setDeletingProject(null);
      await loadProjects(nextPage);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to delete project.",
        "error",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Manage repositories, services, and isolated engineering memory scopes."
        badge={
          <StatusBadge variant="info">
            {total} {total === 1 ? "project" : "projects"}
          </StatusBadge>
        }
        actions={
          <button
            type="button"
            onClick={() => {
              setEditingProject(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            New Project
          </button>
        }
      />

      {intent ? (
        <div className="flex flex-col gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-xs text-indigo-100 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            {intent === "explorer" ? (
              <FileCode2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
            ) : (
              <GitPullRequest className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
            )}
            <div>
              <p className="font-semibold">
                {intent === "explorer"
                  ? "Select a project to open Repository Explorer"
                  : "Select a project to inspect Pull Requests"}
              </p>
              <p className="mt-0.5 text-indigo-200/80">
                {intent === "explorer"
                  ? "Choose any project with a linked GitHub repository below to browse branches and source files."
                  : "Choose any project with a linked GitHub repository below to inspect pull requests against engineering memory."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete("intent");
              setSearchParams(next, { replace: true });
            }}
            className="shrink-0 self-start rounded-md border border-indigo-400/30 bg-indigo-950/50 px-2.5 py-1 text-[11px] font-medium text-indigo-200 hover:bg-indigo-900/60 sm:self-auto"
          >
            Dismiss
          </button>
        </div>
      ) : null}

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
          Loading projects...
        </div>
      ) : projects.length === 0 ? (
        <section className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-indigo-400">
            <FolderGit2 className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-base font-medium text-zinc-100">
            No projects yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-400">
            Create your first project to organize engineering implementations,
            bugs, technical decisions, limitations, and verified solutions.
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingProject(null);
              setModalOpen(true);
            }}
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Create First Project
          </button>
        </section>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {projects.map((project) => (
              <article
                key={project.id}
                className="flex flex-col justify-between rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 transition-colors hover:border-zinc-700/80"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        to={`/projects/${project.id}`}
                        className="text-base font-semibold text-zinc-100 hover:text-indigo-300"
                      >
                        {project.name}
                      </Link>
                      <p className="mt-1 line-clamp-2 text-sm text-zinc-400">
                        {project.description || "No description provided."}
                      </p>
                      {project.github_link ? (
                        <div className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                          <GitBranch className="h-3 w-3" />
                          <span>{project.github_link.full_name}</span>
                        </div>
                      ) : null}
                    </div>
                    <StatusBadge variant="neutral">
                      {project.experience_count}{" "}
                      {project.experience_count === 1 ? "memory" : "memories"}
                    </StatusBadge>
                  </div>

                  {project.technologies.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {project.technologies.map((tech) => (
                        <span
                          key={tech}
                          className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-4">
                  <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      Updated {formatDate(project.updated_at)}
                    </span>
                    {project.repository_url ? (
                      <a
                        href={project.repository_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-indigo-400 hover:text-indigo-300"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Repo
                      </a>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {intent === "explorer" && project.github_link ? (
                      <Link
                        to={`/projects/${project.id}/repository`}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        Open Explorer
                      </Link>
                    ) : null}
                    {intent === "pull-requests" && project.github_link ? (
                      <Link
                        to={`/projects/${project.id}/pull-requests`}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                      >
                        <GitPullRequest className="h-3.5 w-3.5" />
                        Inspect PRs
                      </Link>
                    ) : null}
                    {intent && !project.github_link ? (
                      <span className="text-[11px] text-amber-300/90">
                        Link repo first
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProject(project);
                        setModalOpen(true);
                      }}
                      className="rounded-lg border border-zinc-700/80 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
                      aria-label={`Edit ${project.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingProject(project)}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                      aria-label={`Delete ${project.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <Link
                      to={`/projects/${project.id}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      Open
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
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

      <ProjectFormModal
        open={modalOpen}
        initialProject={editingProject}
        onClose={() => {
          setModalOpen(false);
          setEditingProject(null);
        }}
        onSubmit={handleSaveProject}
      />

      <ConfirmDialog
        open={deletingProject !== null}
        title="Delete Project"
        description={
          deletingProject
            ? `Delete "${deletingProject.name}" and its ${deletingProject.experience_count} engineering experience(s)? This cannot be undone.`
            : ""
        }
        confirmLabel="Delete Project"
        isSubmitting={isDeleting}
        onConfirm={() => void handleDeleteProject()}
        onCancel={() => setDeletingProject(null)}
      />
    </div>
  );
}
