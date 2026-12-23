import { FileCode2, GitPullRequest } from "lucide-react";
import { Link } from "react-router-dom";

interface CodePullRequestTabsProps {
  projectId: string;
  activeTab: "code" | "pull-requests";
}

export function CodePullRequestTabs({
  projectId,
  activeTab,
}: CodePullRequestTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Repository views"
      className="flex items-center gap-1 border-b border-zinc-800/70"
    >
      <Link
        to={`/projects/${projectId}/repository`}
        role="tab"
        aria-selected={activeTab === "code"}
        className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
          activeTab === "code"
            ? "border-indigo-400 text-zinc-100"
            : "border-transparent text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
        }`}
      >
        <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
        Code Explorer
      </Link>
      <Link
        to={`/projects/${projectId}/pull-requests`}
        role="tab"
        aria-selected={activeTab === "pull-requests"}
        className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
          activeTab === "pull-requests"
            ? "border-indigo-400 text-zinc-100"
            : "border-transparent text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
        }`}
      >
        <GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />
        Pull Requests
      </Link>
    </div>
  );
}
