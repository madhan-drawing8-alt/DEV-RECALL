import { useCallback, useEffect, useState } from "react";
import {
  Bot,
  BrainCircuit,
  FileCode2,
  FolderGit2,
  GitPullRequest,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { Link } from "react-router-dom";
import { EngineeringActivityFeed } from "../components/dashboard/EngineeringActivityFeed";
import { ExperienceDetailModal } from "../components/experiences/ExperienceDetailModal";
import { ExperienceFormModal } from "../components/experiences/ExperienceFormModal";
import { ProjectFormModal } from "../components/projects/ProjectFormModal";
import { UniversalSearchModal } from "../components/search/UniversalSearchModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import type { BackendHealthState } from "../hooks/useBackendHealth";
import {
  ApiClientError,
  createExperience,
  createProject,
  deleteExperience,
  fetchAgentRuns,
  fetchDashboardStats,
  fetchExperience,
  fetchProjects,
  updateExperience,
} from "../services/api";
import type {
  AgentRunResponse,
  DashboardStatsResponse,
  Experience,
  ExperiencePayload,
  Project,
  ProjectPayload,
} from "../types/api";
import {
  formatRelativeTimestamp,
  type RecentHistoryItem,
  useRecentHistory,
} from "../utils/recentHistory";
import { getRepositoryIndexStatusMeta } from "../utils/statusLabels";

interface DashboardPageProps {
  backend: BackendHealthState;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: string }).name === "AbortError"
  );
}

function RecentIcon({ type }: { type: RecentHistoryItem["type"] }) {
  switch (type) {
    case "file":
      return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400/90" />;
    case "memory":
      return <BrainCircuit className="h-3.5 w-3.5 shrink-0 text-indigo-400/90" />;
    case "project":
      return <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-sky-400/90" />;
    case "pull_request":
      return <GitPullRequest className="h-3.5 w-3.5 shrink-0 text-purple-400/90" />;
    case "agent_run":
      return <Bot className="h-3.5 w-3.5 shrink-0 text-amber-400/90" />;
  }
}

export function DashboardPage({ backend: _backend }: DashboardPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { recentItems } = useRecentHistory();

  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [statsError, setStatsError] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsTotal, setProjectsTotal] = useState<number | null>(null);
  const [projectsError, setProjectsError] = useState(false);

  const [agentRuns, setAgentRuns] = useState<AgentRunResponse[]>([]);
  const [agentRunsError, setAgentRunsError] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [showExperienceModal, setShowExperienceModal] = useState(false);
  const [editingExperience, setEditingExperience] = useState<Experience | null>(
    null,
  );
  const [detailExperience, setDetailExperience] = useState<Experience | null>(
    null,
  );
  const [deletingExperience, setDeletingExperience] =
    useState<Experience | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadWorkspace = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setDashboardError(null);

    const [statsRes, projectsRes, runsRes] = await Promise.allSettled([
      fetchDashboardStats(signal),
      fetchProjects(1, 20, signal),
      fetchAgentRuns({ page: 1, pageSize: 6 }, signal),
    ]);

    if (signal?.aborted) {
      return;
    }

    if (statsRes.status === "fulfilled") {
      setStats(statsRes.value);
      setStatsError(false);
    } else if (!isAbortError(statsRes.reason)) {
      setStats(null);
      setStatsError(true);
      setDashboardError(
        statsRes.reason instanceof ApiClientError
          ? statsRes.reason.message
          : "Unable to load workspace summary.",
      );
    }

    if (projectsRes.status === "fulfilled") {
      setProjects(projectsRes.value.items);
      setProjectsTotal(projectsRes.value.total);
      setProjectsError(false);
    } else if (!isAbortError(projectsRes.reason)) {
      setProjects([]);
      setProjectsTotal(null);
      setProjectsError(true);
    }

    if (runsRes.status === "fulfilled") {
      setAgentRuns(runsRes.value.items);
      setAgentRunsError(false);
    } else if (!isAbortError(runsRes.reason)) {
      setAgentRuns([]);
      setAgentRunsError(true);
    }

    setIsLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadWorkspace(controller.signal);
    return () => controller.abort();
  }, [loadWorkspace]);

  const handleCreateProject = async (payload: ProjectPayload) => {
    const created = await createProject(payload);
    showToast(`Project "${created.name}" created.`, "success");
    await loadWorkspace();
  };

  const handleSaveExperience = async (payload: ExperiencePayload) => {
    if (editingExperience) {
      const updated = await updateExperience(editingExperience.id, payload);
      setDetailExperience(updated);
      showToast(`Memory "${updated.title}" updated.`, "success");
    } else {
      const created = await createExperience(payload);
      showToast(`Memory "${created.title}" captured.`, "success");
    }
    setEditingExperience(null);
    await loadWorkspace();
  };

  const handleOpenExperienceDetail = async (experienceId: string) => {
    try {
      const full = await fetchExperience(experienceId);
      setDetailExperience(full);
    } catch (error) {
      showToast(
        error instanceof ApiClientError
          ? error.message
          : "Unable to load memory details.",
        "error",
      );
    }
  };

  const handleDeleteExperience = async () => {
    if (!deletingExperience) {
      return;
    }
    setIsDeleting(true);
    try {
      await deleteExperience(deletingExperience.id);
      showToast(`Memory "${deletingExperience.title}" deleted.`, "success");
      setDeletingExperience(null);
      setDetailExperience(null);
      await loadWorkspace();
    } catch (error) {
      showToast(
        error instanceof ApiClientError
          ? error.message
          : "Failed to delete memory.",
        "error",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleNewMemory = () => {
    if (projects.length === 0) {
      showToast("Create a project first to store engineering memories.");
      setShowProjectModal(true);
      return;
    }
    setEditingExperience(null);
    setShowExperienceModal(true);
  };

  const isMac =
    typeof navigator !== "undefined" &&
    /mac/i.test(navigator.platform || navigator.userAgent);
  const shortcutLabel = isMac ? "⌘K" : "Ctrl K";

  const firstName =
    user?.full_name?.trim().split(/\s+/)[0] || user?.username || "there";
  const visibleProjects = projects.slice(0, 4);

  return (
    <div className="space-y-8">
      {/* Minimal Workspace Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100 sm:text-2xl">
            Welcome back, {firstName}
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Your active projects, recent context, and engineering memories.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleNewMemory}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-400"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Memory
          </button>
          <Link
            to="/agent"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-[#0d1016] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-900"
          >
            <Bot className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            Ask Agent
          </Link>
        </div>
      </header>

      {/* Primary Search Entry */}
      <div>
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="flex w-full items-center justify-between gap-3 rounded-lg border border-zinc-800/80 bg-[#0d1016] px-4 py-3 text-left text-sm text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
        >
          <span className="flex min-w-0 items-center gap-3">
            <Search className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden="true" />
            <span className="truncate">
              Search memories, indexed code, projects, or pull requests...
            </span>
          </span>
          <kbd className="hidden shrink-0 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-500 sm:inline-block">
            {shortcutLabel}
          </kbd>
        </button>
      </div>

      {dashboardError ? (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {dashboardError}
        </div>
      ) : null}

      {/* Active Projects & Repositories */}
      <section aria-label="Projects" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
            Projects
          </h2>
          <div className="flex items-center gap-3">
            {projects.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowProjectModal(true)}
                className="text-xs text-zinc-400 transition-colors hover:text-zinc-200"
              >
                + New project
              </button>
            ) : null}
            <Link
              to="/projects"
              className="text-xs font-medium text-indigo-400 transition-colors hover:text-indigo-300"
            >
              {projectsTotal !== null && projectsTotal > visibleProjects.length
                ? `View all (${projectsTotal})`
                : "View all"}
            </Link>
          </div>
        </div>

        {isLoading && projects.length === 0 ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[0, 1].map((slot) => (
              <div
                key={slot}
                className="h-24 animate-pulse rounded-lg border border-zinc-800/70 bg-[#0d1016]"
              />
            ))}
          </div>
        ) : projectsError ? (
          <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-4 text-xs text-amber-200">
            Unable to load projects right now.{" "}
            <Link to="/projects" className="underline hover:text-amber-100">
              Open Projects
            </Link>
          </div>
        ) : visibleProjects.length === 0 ? (
          /* Clean First-Time Onboarding Empty State */
          <div className="rounded-lg border border-dashed border-zinc-800 bg-[#0d1016] px-6 py-10 text-center">
            <h3 className="text-sm font-medium text-zinc-100">
              Set up your workspace
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-zinc-500">
              Create a project to organize engineering memories, link a GitHub
              repository, or upload documentation into your Knowledge Inbox.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setShowProjectModal(true)}
                className="inline-flex items-center gap-1.5 rounded-md bg-indigo-500 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-400"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Create a project
              </button>
              <Link
                to="/integrations"
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
              >
                <FolderGit2 className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                Connect GitHub
              </Link>
              <Link
                to="/inbox"
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
              >
                <Upload className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                Upload a document
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visibleProjects.map((project) => {
              const link = project.github_link;
              const indexMeta = link
                ? getRepositoryIndexStatusMeta(link.index_status)
                : null;
              return (
                <div
                  key={project.id}
                  className="flex flex-col justify-between rounded-lg border border-zinc-800/70 bg-[#0d1016] p-4 transition-colors hover:border-zinc-700/90"
                >
                  <div className="min-w-0">
                    <Link
                      to={`/projects/${project.id}`}
                      className="text-sm font-medium text-zinc-100 transition-colors hover:text-indigo-300"
                    >
                      {project.name}
                    </Link>
                    {link ? (
                      <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                        {link.full_name}
                        {indexMeta
                          ? ` · ${indexMeta.label} (${link.indexed_files_count} ${link.indexed_files_count === 1 ? "file" : "files"})`
                          : ""}
                      </p>
                    ) : (
                      <p className="mt-0.5 truncate text-xs text-zinc-500">
                        No repository linked
                      </p>
                    )}
                  </div>

                  <div className="mt-3.5 flex flex-wrap items-center gap-3 border-t border-zinc-800/60 pt-2.5 text-xs">
                    <Link
                      to={`/memories?project=${project.id}`}
                      className="text-zinc-400 transition-colors hover:text-zinc-100"
                    >
                      Memories
                    </Link>
                    {link ? (
                      <>
                        <Link
                          to={`/projects/${project.id}/repository`}
                          className="text-zinc-400 transition-colors hover:text-zinc-100"
                        >
                          Code
                        </Link>
                        <Link
                          to={`/projects/${project.id}/pull-requests`}
                          className="text-zinc-400 transition-colors hover:text-zinc-100"
                        >
                          Pull Requests
                        </Link>
                      </>
                    ) : (
                      <Link
                        to={`/projects/${project.id}`}
                        className="text-indigo-400 transition-colors hover:text-indigo-300"
                      >
                        Link repository
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently Viewed + Recent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-label="Recently viewed" className="space-y-3">
          <h2 className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
            Recently Viewed
          </h2>
          <div className="divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/70 bg-[#0d1016]">
            {recentItems.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-zinc-500">
                Memories, code files, projects, and PRs you open will appear
                here.
              </p>
            ) : (
              recentItems.slice(0, 5).map((item) => (
                <Link
                  key={item.id}
                  to={item.href}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors hover:bg-zinc-800/30"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <RecentIcon type={item.type} />
                    <span className="truncate font-medium text-zinc-200">
                      {item.title}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                    {formatRelativeTimestamp(item.viewedAt)}
                  </span>
                </Link>
              ))
            )}
          </div>
        </section>

        <EngineeringActivityFeed
          recentExperiences={stats?.recent_experiences ?? []}
          recentAgentRuns={agentRuns}
          projects={projects}
          loading={isLoading}
          hasPartialError={statsError || agentRunsError || projectsError}
          onSelectExperience={(experienceId) =>
            void handleOpenExperienceDetail(experienceId)
          }
        />
      </div>

      <UniversalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />

      <ProjectFormModal
        open={showProjectModal}
        onClose={() => setShowProjectModal(false)}
        onSubmit={handleCreateProject}
      />

      <ExperienceFormModal
        open={showExperienceModal}
        projects={projects}
        initialExperience={editingExperience}
        onClose={() => {
          setShowExperienceModal(false);
          setEditingExperience(null);
        }}
        onSubmit={handleSaveExperience}
      />

      <ExperienceDetailModal
        experience={detailExperience}
        onClose={() => setDetailExperience(null)}
        onEdit={(exp) => {
          setDetailExperience(null);
          setEditingExperience(exp);
          setShowExperienceModal(true);
        }}
        onDelete={(exp) => setDeletingExperience(exp)}
      />

      <ConfirmDialog
        open={Boolean(deletingExperience)}
        title="Delete Engineering Memory"
        description={
          deletingExperience
            ? `Are you sure you want to delete "${deletingExperience.title}"? This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete Memory"
        isSubmitting={isDeleting}
        onCancel={() => setDeletingExperience(null)}
        onConfirm={() => void handleDeleteExperience()}
      />
    </div>
  );
}
