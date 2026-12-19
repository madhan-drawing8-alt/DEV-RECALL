import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  CompactSystemHealth,
} from "../components/dashboard/CompactSystemHealth";
import { ConnectedWorkspacePanel } from "../components/dashboard/ConnectedWorkspacePanel";
import { EngineeringActivityFeed } from "../components/dashboard/EngineeringActivityFeed";
import { MemoryLifecycleHero } from "../components/dashboard/MemoryLifecycleHero";
import {
  type DashboardMetricsData,
  MissionMetricsGrid,
} from "../components/dashboard/MissionMetricsGrid";
import { QuickActionsPanel } from "../components/dashboard/QuickActionsPanel";
import { ExperienceDetailModal } from "../components/experiences/ExperienceDetailModal";
import { ExperienceFormModal } from "../components/experiences/ExperienceFormModal";
import { ProjectFormModal } from "../components/projects/ProjectFormModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useToast } from "../contexts/ToastContext";
import type { BackendHealthState } from "../hooks/useBackendHealth";
import {
  ApiClientError,
  createExperience,
  createProject,
  deleteExperience,
  fetchAgentRuns,
  fetchAgentStatus,
  fetchDashboardStats,
  fetchExperience,
  fetchExperiences,
  fetchGitHubStatus,
  fetchProjects,
  updateExperience,
} from "../services/api";
import type {
  AgentRunResponse,
  AgentStatusResponse,
  DashboardStatsResponse,
  Experience,
  ExperiencePayload,
  GitHubStatusResponse,
  Project,
  ProjectPayload,
} from "../types/api";

interface DashboardPageProps {
  backend: BackendHealthState;
}

function getHeaderBadge(connectionState: BackendHealthState["connectionState"]): {
  variant: "success" | "warning" | "error" | "neutral";
  label: string;
} {
  switch (connectionState) {
    case "connected":
      return { variant: "success", label: "Platform Online" };
    case "degraded":
      return { variant: "warning", label: "Degraded" };
    case "offline":
      return { variant: "error", label: "Backend Offline" };
    default:
      return { variant: "neutral", label: "Checking..." };
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: string }).name === "AbortError"
  );
}

export function DashboardPage({ backend }: DashboardPageProps) {
  const { showToast } = useToast();

  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [statsError, setStatsError] = useState(false);

  const [projects, setProjects] = useState<Project[]>([]);
  const [projectsTotal, setProjectsTotal] = useState<number | null>(null);
  const [projectsError, setProjectsError] = useState(false);

  const [verifiedTotal, setVerifiedTotal] = useState<number | null>(null);
  const [verifiedError, setVerifiedError] = useState(false);

  const [agentRuns, setAgentRuns] = useState<AgentRunResponse[]>([]);
  const [agentRunsTotal, setAgentRunsTotal] = useState<number | null>(null);
  const [agentRunsError, setAgentRunsError] = useState(false);
  const [provenOutcomesTotal, setProvenOutcomesTotal] = useState<number | null>(
    null,
  );

  const [agentStatus, setAgentStatus] = useState<AgentStatusResponse | null>(
    null,
  );
  const [agentStatusError, setAgentStatusError] = useState(false);

  const [githubStatus, setGitHubStatus] = useState<GitHubStatusResponse | null>(
    null,
  );
  const [githubStatusError, setGitHubStatusError] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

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

  const loadDashboard = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setDashboardError(null);

    const results = await Promise.allSettled([
      fetchDashboardStats(signal),
      fetchProjects(1, 100, signal),
      fetchExperiences(
        { verificationStatus: "verified", page: 1, pageSize: 1 },
        signal,
      ),
      fetchAgentRuns({ page: 1, pageSize: 8 }, signal),
      fetchAgentRuns(
        { outcomeStatus: "successfully_tested", page: 1, pageSize: 1 },
        signal,
      ),
      fetchAgentStatus(signal),
      fetchGitHubStatus(signal),
    ]);

    if (signal?.aborted) {
      return;
    }

    const [
      statsRes,
      projectsRes,
      verifiedRes,
      runsRes,
      provenRunsRes,
      agentStatusRes,
      githubStatusRes,
    ] = results;

    if (statsRes.status === "fulfilled") {
      setStats(statsRes.value);
      setStatsError(false);
    } else if (!isAbortError(statsRes.reason)) {
      setStats(null);
      setStatsError(true);
      const errMsg =
        statsRes.reason instanceof ApiClientError
          ? statsRes.reason.message
          : "Failed to load dashboard summary.";
      setDashboardError(errMsg);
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

    if (verifiedRes.status === "fulfilled") {
      setVerifiedTotal(verifiedRes.value.total);
      setVerifiedError(false);
    } else if (!isAbortError(verifiedRes.reason)) {
      setVerifiedTotal(null);
      setVerifiedError(true);
    }

    if (runsRes.status === "fulfilled") {
      setAgentRuns(runsRes.value.items);
      setAgentRunsTotal(runsRes.value.total);
      setAgentRunsError(false);
    } else if (!isAbortError(runsRes.reason)) {
      setAgentRuns([]);
      setAgentRunsTotal(null);
      setAgentRunsError(true);
    }

    if (provenRunsRes.status === "fulfilled") {
      setProvenOutcomesTotal(provenRunsRes.value.total);
    } else if (!isAbortError(provenRunsRes.reason)) {
      setProvenOutcomesTotal(null);
    }

    if (agentStatusRes.status === "fulfilled") {
      setAgentStatus(agentStatusRes.value);
      setAgentStatusError(false);
    } else if (!isAbortError(agentStatusRes.reason)) {
      setAgentStatus(null);
      setAgentStatusError(true);
    }

    if (githubStatusRes.status === "fulfilled") {
      setGitHubStatus(githubStatusRes.value);
      setGitHubStatusError(false);
    } else if (!isAbortError(githubStatusRes.reason)) {
      setGitHubStatus(null);
      setGitHubStatusError(true);
    }

    setIsLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadDashboard(controller.signal);
    return () => controller.abort();
  }, [loadDashboard]);

  const handleRefreshAll = () => {
    void backend.refresh();
    void loadDashboard();
  };

  const handleCreateProject = async (payload: ProjectPayload) => {
    const created = await createProject(payload);
    showToast(`Project "${created.name}" created.`, "success");
    await loadDashboard();
  };

  const handleSaveExperience = async (payload: ExperiencePayload) => {
    if (editingExperience) {
      const updated = await updateExperience(editingExperience.id, payload);
      setDetailExperience(updated);
      showToast(`Experience "${updated.title}" updated.`, "success");
    } else {
      const created = await createExperience(payload);
      showToast(`Experience "${created.title}" captured.`, "success");
    }
    setEditingExperience(null);
    await loadDashboard();
  };

  const handleOpenExperienceDetail = async (experienceId: string) => {
    try {
      const full = await fetchExperience(experienceId);
      setDetailExperience(full);
    } catch (error) {
      showToast(
        error instanceof ApiClientError
          ? error.message
          : "Unable to load experience details.",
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
      showToast(`Experience "${deletingExperience.title}" deleted.`, "success");
      setDeletingExperience(null);
      setDetailExperience(null);
      await loadDashboard();
    } catch (error) {
      showToast(
        error instanceof ApiClientError
          ? error.message
          : "Failed to delete experience.",
        "error",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCaptureExperienceAction = () => {
    if (projects.length === 0) {
      showToast(
        "Create a project first so your engineering experience has a project home.",
      );
      setShowProjectModal(true);
      return;
    }
    setEditingExperience(null);
    setShowExperienceModal(true);
  };

  // Derive workspace repository & index totals strictly from loaded backend payloads.
  const linkedProject =
    projects.find((project) => project.github_link !== null && project.github_link !== undefined) ??
    null;

  const canFallbackLinkedCount =
    !projectsError &&
    projectsTotal !== null &&
    projects.length >= projectsTotal;

  const linkedRepositoriesCount = githubStatus
    ? githubStatus.linked_repository_count
    : canFallbackLinkedCount
      ? projects.filter((project) => Boolean(project.github_link)).length
      : null;

  const linkedRepositoriesError =
    githubStatus === null && !canFallbackLinkedCount && (githubStatusError || projectsError);

  const indexedFilesTotal = projectsError
    ? null
    : projects.reduce(
        (sum, project) => sum + (project.github_link?.indexed_files_count ?? 0),
        0,
      );

  const indexedChunksTotal = projectsError
    ? null
    : projects.reduce(
        (sum, project) =>
          sum + (project.github_link?.indexed_chunks_count ?? 0),
        0,
      );

  const indexedCodePartialScope =
    !projectsError &&
    projectsTotal !== null &&
    projects.length < projectsTotal;

  const metrics: DashboardMetricsData = {
    totalExperiences: stats ? stats.total_experiences : null,
    experiencesError: statsError,
    experiencesByType: stats ? stats.experiences_by_type : null,
    verifiedExperiences: verifiedTotal,
    verifiedError,
    agentRunsTotal,
    agentRunsError,
    provenOutcomesTotal,
    linkedRepositories: linkedRepositoriesCount,
    linkedRepositoriesError,
    totalProjects: stats
      ? stats.total_projects
      : projectsTotal,
    indexedFilesTotal,
    indexedChunksTotal,
    indexedCodePartialScope,
    indexedCodeError: projectsError,
    loading: isLoading,
  };

  const isBusy =
    backend.connectionState === "checking" || backend.isRefreshing;
  const headerBadge = getHeaderBadge(backend.connectionState);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Engineering memory mission control for active knowledge, agent learning, and connected repositories."
        badge={
          <StatusBadge variant={headerBadge.variant}>
            {headerBadge.label}
          </StatusBadge>
        }
        actions={
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={isBusy}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {isBusy ? "Refreshing..." : "Refresh Workspace"}
          </button>
        }
      />

      {dashboardError ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {dashboardError}
        </div>
      ) : null}

      {/* A. Welcome / Hero + Remember -> Recall -> Learn -> Reuse */}
      <MemoryLifecycleHero />

      {/* B. Key Metrics */}
      <MissionMetricsGrid metrics={metrics} />

      {/* E. Quick Actions */}
      <QuickActionsPanel
        linkedProject={linkedProject}
        hasProjects={projects.length > 0}
        onCaptureExperience={handleCaptureExperienceAction}
      />

      {/* C & D. Recent Engineering Activity + Connected Engineering Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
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

        <ConnectedWorkspacePanel
          projects={projects}
          totalProjects={projectsTotal}
          githubStatus={githubStatus}
          loading={isLoading}
          error={projectsError}
          onNewProject={() => setShowProjectModal(true)}
        />
      </div>

      {/* F. System Health — Compact Status + Expandable Technical Diagnostics */}
      <CompactSystemHealth
        backend={backend}
        agentStatus={agentStatus}
        agentStatusError={agentStatusError}
        githubStatus={githubStatus}
        githubStatusError={githubStatusError}
        isCheckingIntegrations={isLoading}
        onRefreshAll={handleRefreshAll}
      />

      {/* Preserved Modals for Direct Dashboard Capture & Inspection */}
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
        title="Delete Engineering Experience"
        description={
          deletingExperience
            ? `Are you sure you want to delete "${deletingExperience.title}"? This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete Experience"
        isSubmitting={isDeleting}
        onCancel={() => setDeletingExperience(null)}
        onConfirm={() => void handleDeleteExperience()}
      />
    </div>
  );
}
