import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  FolderGit2,
  Plus,
  RefreshCw,
} from "lucide-react";
import { Link } from "react-router-dom";
import { ExperienceDetailModal } from "../components/experiences/ExperienceDetailModal";
import { ExperienceFormModal } from "../components/experiences/ExperienceFormModal";
import { ProjectFormModal } from "../components/projects/ProjectFormModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import {
  EXPERIENCE_TYPE_OPTIONS,
  ExperienceTypeBadge,
  VerificationStatusBadge,
} from "../components/ui/ExperienceBadges";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import type { BackendHealthState } from "../hooks/useBackendHealth";
import {
  API_BASE_URL,
  createExperience,
  createProject,
  deleteExperience,
  fetchDashboardStats,
  fetchExperience,
  fetchProjects,
  updateExperience,
} from "../services/api";
import type {
  DashboardStatsResponse,
  Experience,
  ExperiencePayload,
  Project,
  ProjectPayload,
} from "../types/api";

interface DashboardPageProps {
  backend: BackendHealthState;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString();
}

export function DashboardPage({ backend }: DashboardPageProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const {
    connectionState,
    isRefreshing,
    health,
    overview,
    latencyMs,
    lastCheckedAt,
    errorMessage,
    refresh,
  } = backend;

  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [allProjects, setAllProjects] = useState<Project[]>([]);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState<string | null>(null);

  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [viewingExp, setViewingExp] = useState<Experience | null>(null);
  const [editingExp, setEditingExp] = useState<Experience | null>(null);
  const [deletingExp, setDeletingExp] = useState<Experience | null>(null);
  const [isDeletingExp, setIsDeletingExp] = useState(false);

  const loadDashboard = useCallback(async () => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      const [dashboardData, projectsData] = await Promise.all([
        fetchDashboardStats(),
        fetchProjects(1, 50),
      ]);
      setStats(dashboardData);
      setAllProjects(projectsData.items);
    } catch (error) {
      setStatsError(
        error instanceof Error
          ? error.message
          : "Failed to load dashboard statistics.",
      );
    } finally {
      setStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleRefreshAll = async () => {
    await Promise.all([refresh(), loadDashboard()]);
  };

  const handleCreateProject = async (payload: ProjectPayload) => {
    const created = await createProject(payload);
    showToast(`Project "${created.name}" created.`, "success");
    await loadDashboard();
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
    await loadDashboard();
  };

  const handleOpenExperienceDetail = async (experienceId: string) => {
    try {
      const detail = await fetchExperience(experienceId);
      setViewingExp(detail);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to open experience.",
        "error",
      );
    }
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
      await loadDashboard();
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to delete experience.",
        "error",
      );
    } finally {
      setIsDeletingExp(false);
    }
  };

  const isBusy = connectionState === "checking" || isRefreshing;

  const statusBadge = (() => {
    if (isRefreshing) {
      return <StatusBadge variant="neutral">Refreshing Health...</StatusBadge>;
    }
    switch (connectionState) {
      case "connected":
        return (
          <StatusBadge variant="success">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Backend Healthy
          </StatusBadge>
        );
      case "degraded":
        return (
          <StatusBadge variant="warning">
            <AlertTriangle className="h-3.5 w-3.5" />
            Backend Degraded
          </StatusBadge>
        );
      case "offline":
        return (
          <StatusBadge variant="error">
            <AlertTriangle className="h-3.5 w-3.5" />
            Backend Unreachable
          </StatusBadge>
        );
      default:
        return <StatusBadge variant="neutral">Checking Backend...</StatusBadge>;
    }
  })();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={
          user
            ? `Workspace summary for ${user.full_name || user.username} — live project, experience, and backend diagnostics.`
            : "Workspace summary, live database metrics, and backend health diagnostics."
        }
        badge={statusBadge}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleRefreshAll()}
              disabled={isBusy}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
              />
              {isBusy ? "Checking..." : "Refresh Health"}
            </button>
            <button
              type="button"
              onClick={() => setProjectModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <Plus className="h-3.5 w-3.5" />
              New Project
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingExp(null);
                setExpModalOpen(true);
              }}
              disabled={allProjects.length === 0}
              title={
                allProjects.length === 0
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

      {statsError ? (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          {statsError}
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-7">
        <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-400">Total Projects</p>
            <FolderGit2 className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-100">
            {statsLoading && !stats ? "—" : (stats?.total_projects ?? 0)}
          </p>
          <Link
            to="/projects"
            className="mt-2 inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
          >
            Manage projects <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-400">
              Engineering Experiences
            </p>
            <BrainCircuit className="h-4 w-4 text-indigo-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold text-zinc-100">
            {statsLoading && !stats ? "—" : (stats?.total_experiences ?? 0)}
          </p>
          <Link
            to="/memories"
            className="mt-2 inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300"
          >
            Browse experiences <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 sm:col-span-2 lg:col-span-3">
          <p className="text-xs font-medium text-zinc-400">
            Experiences by Type
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {EXPERIENCE_TYPE_OPTIONS.map((opt) => (
              <div
                key={opt.value}
                className="flex items-center justify-between rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-2.5 py-2"
              >
                <span className="text-xs text-zinc-400">{opt.label}</span>
                <span className="font-mono text-xs font-semibold text-zinc-100">
                  {stats
                    ? stats.experiences_by_type[opt.value]
                    : statsLoading
                      ? "—"
                      : 0}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
            <div className="flex items-center gap-2.5">
              <BrainCircuit className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Recently Added Experiences
              </h2>
            </div>
            <Link
              to="/memories"
              className="text-xs text-indigo-400 hover:text-indigo-300"
            >
              View all
            </Link>
          </div>

          {statsLoading && !stats ? (
            <p className="mt-4 text-xs text-zinc-400">
              Loading recent experiences...
            </p>
          ) : !stats || stats.recent_experiences.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 p-5 text-center">
              <p className="text-xs font-medium text-zinc-300">
                No engineering experiences recorded yet.
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Create a project and record your first technical decision, bug,
                or verified solution.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-2.5">
              {stats.recent_experiences.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleOpenExperienceDetail(item.id)}
                  className="flex w-full items-start justify-between gap-3 rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-4 py-3 text-left transition-colors hover:border-zinc-700"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <ExperienceTypeBadge type={item.experience_type} />
                      <VerificationStatusBadge
                        status={item.verification_status}
                      />
                    </div>
                    <p className="truncate text-sm font-medium text-zinc-100">
                      {item.title}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {item.project_name} · {formatDate(item.created_at)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
          <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
            <div className="flex items-center gap-2.5">
              <FolderGit2 className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Recent Projects
              </h2>
            </div>
            <Link
              to="/projects"
              className="text-xs text-indigo-400 hover:text-indigo-300"
            >
              View all
            </Link>
          </div>

          {statsLoading && !stats ? (
            <p className="mt-4 text-xs text-zinc-400">
              Loading recent projects...
            </p>
          ) : !stats || stats.recent_projects.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/40 p-5 text-center">
              <p className="text-xs font-medium text-zinc-300">
                No projects created yet.
              </p>
              <button
                type="button"
                onClick={() => setProjectModalOpen(true)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Project
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-2.5">
              {stats.recent_projects.map((proj) => (
                <Link
                  key={proj.id}
                  to={`/projects/${proj.id}`}
                  className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-4 py-3 transition-colors hover:border-zinc-700"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="truncate text-sm font-medium text-zinc-100">
                      {proj.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {proj.technologies.slice(0, 4).map((tech) => (
                        <span
                          key={tech}
                          className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-sm font-semibold text-zinc-100">
                      {proj.experience_count}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      {proj.experience_count === 1
                        ? "experience"
                        : "experiences"}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
        <div className="flex flex-col gap-3 border-b border-zinc-800/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Backend Health &amp; API Connection
            </h2>
          </div>
          <code className="max-w-full break-all rounded bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400">
            GET {API_BASE_URL}/api/health
          </code>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className={`mt-4 rounded-lg border p-4 text-sm ${
              connectionState === "degraded"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
                : "border-rose-500/30 bg-rose-500/10 text-rose-200"
            }`}
          >
            <p className="font-medium">
              {connectionState === "degraded"
                ? "FastAPI backend is running in a degraded state."
                : "Could not connect to the FastAPI backend."}
            </p>
            <p className="mt-1 text-xs opacity-90">{errorMessage}</p>
            {connectionState === "offline" ? (
              <p className="mt-2 font-mono text-xs opacity-80">
                Ensure uvicorn is running on {API_BASE_URL} and CORS allows this
                origin.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <p className="text-xs text-zinc-500">API Status</p>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {health ? health.status.toUpperCase() : connectionState.toUpperCase()}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {health ? `${health.service} v${health.version}` : "No response"}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <p className="text-xs text-zinc-500">SQLite Database</p>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {health ? health.database.toUpperCase() : "UNKNOWN"}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {overview
                ? `Dialect: ${overview.database_dialect}`
                : "SQLAlchemy session check"}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-zinc-500">Hindsight Memory</p>
              {health ? (
                <StatusBadge
                  variant={
                    health.hindsight === "connected"
                      ? "success"
                      : health.hindsight === "degraded"
                        ? "warning"
                        : health.hindsight === "unreachable"
                          ? "error"
                          : "neutral"
                  }
                >
                  {health.hindsight}
                </StatusBadge>
              ) : null}
            </div>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {health ? health.hindsight.toUpperCase() : "UNKNOWN"}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              {health
                ? health.hindsight === "connected"
                  ? health.hindsight_version
                    ? `Server v${health.hindsight_version}`
                    : "Cloud connected"
                  : health.hindsight === "disabled"
                    ? "Integration disabled"
                    : health.hindsight === "degraded"
                      ? "Service degraded"
                      : "Outage — SQLite active"
                : "Awaiting health check"}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <p className="text-xs text-zinc-500">Environment</p>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {health ? health.environment : "—"}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Latency: {latencyMs !== null ? `${latencyMs} ms` : "—"}
            </p>
          </div>

          <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4">
            <p className="text-xs text-zinc-500">Last Checked</p>
            <p className="mt-1.5 font-mono text-base font-semibold text-zinc-100">
              {formatTimestamp(lastCheckedAt)}
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Server time: {formatTimestamp(health?.timestamp ?? null)}
            </p>
          </div>
        </div>
      </section>

      <ProjectFormModal
        open={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        onSubmit={handleCreateProject}
      />

      <ExperienceFormModal
        open={expModalOpen}
        projects={allProjects}
        initialExperience={editingExp}
        onClose={() => {
          setExpModalOpen(false);
          setEditingExp(null);
        }}
        onSubmit={handleSaveExperience}
      />

      <ExperienceDetailModal
        experience={viewingExp}
        onClose={() => setViewingExp(null)}
        onEdit={(exp) => {
          setEditingExp(exp);
          setExpModalOpen(true);
        }}
        onDelete={(exp) => setDeletingExp(exp)}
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
    </div>
  );
}
