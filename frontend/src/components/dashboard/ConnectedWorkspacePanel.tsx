import {
  ArrowUpRight,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Plus,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { GitHubStatusResponse, Project } from "../../types/api";
import { getRepositoryIndexStatusMeta } from "../../utils/statusLabels";
import { StatusBadge } from "../ui/StatusBadge";

interface ConnectedWorkspacePanelProps {
  projects: Project[];
  totalProjects: number | null;
  githubStatus: GitHubStatusResponse | null;
  loading: boolean;
  error: boolean;
  onNewProject: () => void;
}

// Shared repository index status helper handles known + unknown statuses.

export function ConnectedWorkspacePanel({
  projects,
  totalProjects,
  githubStatus,
  loading,
  error,
  onNewProject,
}: ConnectedWorkspacePanelProps) {
  const visibleProjects = projects.slice(0, 5);

  return (
    <section
      aria-label="Connected Engineering Workspace"
      className="flex flex-col rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3.5">
        <div className="flex items-center gap-2">
          <FolderGit2 className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-zinc-100">
            Connected Engineering Workspace
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onNewProject}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Project
          </button>
          <Link
            to="/projects"
            className="text-xs font-medium text-indigo-400 transition-colors hover:text-indigo-300"
          >
            {totalProjects !== null && totalProjects > visibleProjects.length
              ? `View all (${totalProjects})`
              : "All projects"}
          </Link>
        </div>
      </div>

      {/* Compact GitHub Account Context */}
      {githubStatus ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-[#0d1016] px-3.5 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <GitBranch className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
            {githubStatus.connected && githubStatus.github_login ? (
              <span className="truncate text-zinc-300">
                GitHub connected as{" "}
                <span className="font-semibold text-zinc-100">
                  @{githubStatus.github_login}
                </span>
                {" · "}
                {githubStatus.installation_count} installation
                {githubStatus.installation_count === 1 ? "" : "s"} (read-only)
              </span>
            ) : githubStatus.status === "ready" ? (
              <span className="text-zinc-400">
                GitHub App ready · Connect your account in Settings to link
                repositories
              </span>
            ) : (
              <span className="text-zinc-500">
                GitHub App integration not configured
              </span>
            )}
          </div>
          <Link
            to="/settings"
            className="shrink-0 font-medium text-indigo-400 hover:text-indigo-300"
          >
            {githubStatus.connected ? "Manage" : "Configure"}
          </Link>
        </div>
      ) : null}

      <div className="mt-3.5 flex-1">
        {loading && visibleProjects.length === 0 ? (
          <div className="space-y-2.5">
            {[0, 1, 2].map((slot) => (
              <div
                key={slot}
                className="h-20 animate-pulse rounded-lg border border-zinc-800/60 bg-zinc-900/60"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-5 text-center">
            <p className="text-sm font-medium text-amber-200">
              Project workspace data is unavailable
            </p>
            <p className="mt-1 text-xs text-amber-300/80">
              Refresh health or open Projects to retry loading repository links.
            </p>
          </div>
        ) : visibleProjects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 bg-[#0d1016] px-4 py-8 text-center">
            <p className="text-sm font-medium text-zinc-300">
              No projects in your workspace yet
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Create a project to organize engineering memories and link a
              GitHub repository for code indexing.
            </p>
            <button
              type="button"
              onClick={onNewProject}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-400"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Create First Project
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleProjects.map((project) => {
              const link = project.github_link;
              const indexBadge = link
                ? getRepositoryIndexStatusMeta(link.index_status)
                : null;

              return (
                <div
                  key={project.id}
                  className="rounded-lg border border-zinc-800/70 bg-[#0d1016] p-3.5 transition-colors hover:border-zinc-700"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/projects/${project.id}`}
                          className="text-sm font-semibold text-zinc-100 transition-colors hover:text-indigo-300"
                        >
                          {project.name}
                        </Link>
                        <StatusBadge variant="neutral">
                          {project.experience_count}{" "}
                          {project.experience_count === 1
                            ? "memory"
                            : "memories"}
                        </StatusBadge>
                      </div>

                      {link ? (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-mono text-zinc-300">
                            {link.full_name}
                          </span>
                          <StatusBadge variant="neutral">
                            {link.is_private ? "Private" : "Public"}
                          </StatusBadge>
                          <StatusBadge
                            variant="neutral"
                            title="DEVRECALL can inspect files and pull requests, but cannot modify your repository."
                          >
                            Read-Only Access
                          </StatusBadge>
                          {indexBadge ? (
                            <StatusBadge
                              variant={indexBadge.variant}
                              title={indexBadge.description}
                            >
                              {indexBadge.label}
                            </StatusBadge>
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-xs text-zinc-500">
                          No GitHub repository linked
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <Link
                        to={`/projects/${project.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
                      >
                        Overview
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </Link>
                      {link ? (
                        <>
                          <Link
                            to={`/projects/${project.id}/repository`}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-xs text-sky-300 transition-colors hover:bg-sky-500/20"
                          >
                            Explorer
                          </Link>
                          <Link
                            to={`/projects/${project.id}/pull-requests`}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white"
                          >
                            <GitPullRequest
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            PRs
                          </Link>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {link ? (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-zinc-800/60 pt-2 text-[11px] text-zinc-500">
                      <span>
                        Branch:{" "}
                        <span className="font-mono text-zinc-300">
                          {link.indexed_branch ??
                            link.default_branch ??
                            "default"}
                        </span>
                      </span>
                      <span>
                        Indexed:{" "}
                        <span className="font-medium text-zinc-300">
                          {(link.indexed_files_count ?? 0).toLocaleString()}{" "}
                          files
                        </span>
                        {" · "}
                        <span className="font-medium text-zinc-300">
                          {(link.indexed_chunks_count ?? 0).toLocaleString()}{" "}
                          chunks
                        </span>
                      </span>
                      {link.last_indexed_at ? (
                        <span>
                          Updated{" "}
                          {new Date(link.last_indexed_at).toLocaleDateString()}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
