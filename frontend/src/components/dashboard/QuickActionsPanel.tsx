import {
  Bot,
  FolderGit2,
  Plus,
  Search,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { Project } from "../../types/api";

interface QuickActionsPanelProps {
  linkedProject: Project | null;
  hasProjects: boolean;
  onCaptureExperience: () => void;
}

export function QuickActionsPanel({
  linkedProject,
  hasProjects,
  onCaptureExperience,
}: QuickActionsPanelProps) {
  const explorerTarget = linkedProject
    ? `/projects/${linkedProject.id}/repository`
    : "/projects";

  const explorerSubtitle = linkedProject?.github_link
    ? linkedProject.github_link.full_name
    : hasProjects
      ? "Link a repository in Projects"
      : "Create a project to link code";

  return (
    <section aria-label="Quick Actions" className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Quick Actions
        </h2>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={onCaptureExperience}
          className="group flex items-start gap-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 text-left transition-colors hover:border-indigo-400/50 hover:bg-indigo-500/15"
        >
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/15 text-indigo-300">
            <Plus className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-100 group-hover:text-white">
              Capture Experience
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              {hasProjects
                ? "Record an implementation, bug, or verified fix"
                : "Create your first project and log a memory"}
            </p>
          </div>
        </button>

        <Link
          to="/search"
          className="group flex items-start gap-3 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-4 transition-colors hover:border-zinc-700 hover:bg-zinc-900/80"
        >
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800/80 text-zinc-300 group-hover:text-white">
            <Search className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-100 group-hover:text-white">
              Search Memory &amp; Code
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Keyword, smart memory recall &amp; indexed repository code
            </p>
          </div>
        </Link>

        <Link
          to="/agent"
          className="group flex items-start gap-3 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-4 transition-colors hover:border-zinc-700 hover:bg-zinc-900/80"
        >
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-100 group-hover:text-white">
              Ask the AI Agent
            </p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Get REUSE / ADAPT / CREATE analysis from evidence
            </p>
          </div>
        </Link>

        <Link
          to={explorerTarget}
          className="group flex items-start gap-3 rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-4 transition-colors hover:border-zinc-700 hover:bg-zinc-900/80"
        >
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-300">
            <FolderGit2 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-zinc-100 group-hover:text-white">
              Explore Repository
            </p>
            <p className="mt-0.5 truncate text-xs text-zinc-400">
              {explorerSubtitle}
            </p>
          </div>
        </Link>
      </div>
    </section>
  );
}
