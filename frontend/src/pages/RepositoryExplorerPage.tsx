import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronRight,
  Copy,
  ExternalLink,
  FileCode2,
  FileWarning,
  Folder,
  FolderOpen,
  GitBranch,
  HardDrive,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CodePullRequestTabs } from "../components/projects/CodePullRequestTabs";
import { Breadcrumbs, type BreadcrumbSegment } from "../components/ui/Breadcrumbs";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import {
  ApiClientError,
  fetchProject,
  fetchProjectGitHubBranches,
  fetchProjectGitHubFile,
  fetchProjectGitHubTree,
} from "../services/api";
import type {
  GitHubBranchItem,
  GitHubFileResponse,
  GitHubTreeEntry,
  Project,
} from "../types/api";
import { recordRecentItem } from "../utils/recentHistory";

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function classifyExplorerError(error: unknown): {
  kind: "rate_limit" | "reconnect" | "unlinked" | "generic";
  message: string;
} {
  if (error instanceof ApiClientError) {
    if (error.status === 429 || error.code === "github_rate_limited") {
      return { kind: "rate_limit", message: error.message };
    }
    if (
      error.status === 424 ||
      error.code === "github_token_unauthorized" ||
      error.code === "github_token_corrupted"
    ) {
      return { kind: "reconnect", message: error.message };
    }
    if (error.code === "github_link_not_found") {
      return { kind: "unlinked", message: error.message };
    }
  }
  return {
    kind: "generic",
    message:
      error instanceof Error
        ? error.message
        : "Failed to load repository data.",
  };
}

export function RepositoryExplorerPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { showToast } = useToast();
  const { user } = useAuth();

  const urlPath = searchParams.get("path") ?? "";
  const urlRef = searchParams.get("ref") ?? "";
  const urlStartLineRaw = Number.parseInt(searchParams.get("startLine") ?? "", 10);
  const urlEndLineRaw = Number.parseInt(searchParams.get("endLine") ?? "", 10);
  const highlightStart =
    Number.isFinite(urlStartLineRaw) && urlStartLineRaw > 0
      ? urlStartLineRaw
      : null;
  const highlightEnd =
    highlightStart !== null &&
    Number.isFinite(urlEndLineRaw) &&
    urlEndLineRaw >= highlightStart
      ? urlEndLineRaw
      : highlightStart;

  const [project, setProject] = useState<Project | null>(null);
  const [branches, setBranches] = useState<GitHubBranchItem[]>([]);
  const [selectedRef, setSelectedRef] = useState<string>("");
  const [currentPath, setCurrentPath] = useState<string>("");
  const [treeEntries, setTreeEntries] = useState<GitHubTreeEntry[]>([]);

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [fileData, setFileData] = useState<GitHubFileResponse | null>(null);

  const [isLoadingProject, setIsLoadingProject] = useState(true);
  const [isLoadingTree, setIsLoadingTree] = useState(false);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const lineRowRefs = useRef<Record<number, HTMLTableRowElement | null>>({});

  const [pageError, setPageError] = useState<{
    kind: "rate_limit" | "reconnect" | "unlinked" | "generic";
    message: string;
  } | null>(null);
  const [fileError, setFileError] = useState<{
    kind: "rate_limit" | "reconnect" | "unlinked" | "generic";
    message: string;
  } | null>(null);

  const loadDirectory = useCallback(
    async (pid: string, dirPath: string, ref: string | null) => {
      setIsLoadingTree(true);
      setPageError(null);
      try {
        const res = await fetchProjectGitHubTree(pid, {
          path: dirPath,
          ref,
        });
        setCurrentPath(res.path);
        setSelectedRef(res.ref);
        setTreeEntries(res.items);
      } catch (error) {
        setPageError(classifyExplorerError(error));
      } finally {
        setIsLoadingTree(false);
      }
    },
    [],
  );

  const loadFile = useCallback(
    async (pid: string, filePath: string, ref: string | null) => {
      setSelectedFilePath(filePath);
      setIsLoadingFile(true);
      setFileError(null);
      try {
        const res = await fetchProjectGitHubFile(pid, {
          path: filePath,
          ref,
        });
        setFileData(res);
      } catch (error) {
        setFileData(null);
        setFileError(classifyExplorerError(error));
      } finally {
        setIsLoadingFile(false);
      }
    },
    [],
  );

  const initializeExplorer = useCallback(async () => {
    if (!projectId) {
      return;
    }
    setIsLoadingProject(true);
    setPageError(null);
    setFileData(null);
    setSelectedFilePath(null);
    try {
      const proj = await fetchProject(projectId);
      setProject(proj);

      if (!proj.github_link) {
        setPageError({
          kind: "unlinked",
          message: "No GitHub repository is linked to this project yet.",
        });
        return;
      }

      const initialRef = urlRef || proj.github_link.default_branch || "";
      setSelectedRef(initialRef);

      const parentDir = urlPath.includes("/")
        ? urlPath.slice(0, urlPath.lastIndexOf("/"))
        : "";

      const [branchesRes] = await Promise.all([
        fetchProjectGitHubBranches(projectId).catch(() => null),
        loadDirectory(projectId, parentDir, initialRef || null),
      ]);
      if (branchesRes) {
        setBranches(branchesRes.items);
        if (!initialRef && branchesRes.default_branch) {
          setSelectedRef(branchesRes.default_branch);
        }
      }
      if (urlPath) {
        await loadFile(projectId, urlPath, initialRef || null);
      }
    } catch (error) {
      setPageError(classifyExplorerError(error));
    } finally {
      setIsLoadingProject(false);
    }
  }, [projectId, urlPath, urlRef, loadDirectory, loadFile]);

  useEffect(() => {
    void initializeExplorer();
  }, [initializeExplorer]);

  useEffect(() => {
    if (!fileData || !project || !user?.id) {
      return;
    }
    const targetRef = fileData.ref || selectedRef;
    const href = `/projects/${project.id}/repository?path=${encodeURIComponent(fileData.path)}${
      targetRef ? `&ref=${encodeURIComponent(targetRef)}` : ""
    }`;
    recordRecentItem(user.id, {
      id: `file:${project.id}:${fileData.path}`,
      type: "file",
      title: fileData.name,
      subtitle: project.github_link?.full_name || project.name,
      breadcrumb: `${project.name} → ${fileData.path}`,
      href,
    });
  }, [fileData, project, selectedRef, user?.id]);

  useEffect(() => {
    if (!fileData?.viewable || !highlightStart) {
      return;
    }
    if (urlPath && fileData.path !== urlPath) {
      return;
    }
    const rowEl = lineRowRefs.current[highlightStart];
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [fileData, highlightStart, urlPath]);

  const updateUrlSelection = (
    nextPath: string | null,
    nextRef: string | null,
  ) => {
    const next = new URLSearchParams();
    if (nextPath) {
      next.set("path", nextPath);
    }
    if (nextRef) {
      next.set("ref", nextRef);
    }
    setSearchParams(next, { replace: true });
  };

  const breadcrumbs = useMemo(() => {
    if (!currentPath) {
      return [];
    }
    const parts = currentPath.split("/").filter(Boolean);
    return parts.map((segment, index) => ({
      label: segment,
      path: parts.slice(0, index + 1).join("/"),
    }));
  }, [currentPath]);

  const handleEntryClick = (entry: GitHubTreeEntry) => {
    if (!projectId) {
      return;
    }
    if (entry.entry_type === "dir") {
      setFileData(null);
      setSelectedFilePath(null);
      setFileError(null);
      updateUrlSelection(null, selectedRef || null);
      void loadDirectory(projectId, entry.path, selectedRef || null);
    } else {
      updateUrlSelection(entry.path, selectedRef || null);
      void loadFile(projectId, entry.path, selectedRef || null);
    }
  };

  const handleBranchChange = (nextRef: string) => {
    if (!projectId) {
      return;
    }
    setSelectedRef(nextRef);
    setFileData(null);
    setSelectedFilePath(null);
    setFileError(null);
    updateUrlSelection(null, nextRef || null);
    void loadDirectory(projectId, "", nextRef);
  };

  const handleCopyPath = async () => {
    if (!fileData) {
      return;
    }
    try {
      await navigator.clipboard.writeText(fileData.path);
      showToast(`Copied "${fileData.path}".`, "success");
    } catch {
      showToast("Could not copy path to clipboard.", "error");
    }
  };

  const lines = useMemo(() => {
    if (!fileData?.content) {
      return [];
    }
    return fileData.content.split(/\r?\n/);
  }, [fileData]);

  if (isLoadingProject) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
        Loading read-only repository explorer...
      </div>
    );
  }

  const pageBreadcrumbs: BreadcrumbSegment[] = [
    { label: "Projects", to: "/projects" },
    ...(project
      ? [{ label: project.name, to: `/projects/${project.id}` }]
      : []),
    {
      label: "Repository Explorer",
      onClick: fileData
        ? () => {
            if (!projectId) return;
            setFileData(null);
            setSelectedFilePath(null);
            updateUrlSelection(null, selectedRef || null);
            void loadDirectory(projectId, "", selectedRef || null);
          }
        : undefined,
    },
    ...(fileData ? [{ label: fileData.path }] : []),
  ];

  return (
    <div className="space-y-6">
      <Breadcrumbs items={pageBreadcrumbs} />
      {projectId ? (
        <CodePullRequestTabs projectId={projectId} activeTab="code" />
      ) : null}

      <PageHeader
        title="Repository Explorer"
        description={
          project?.github_link
            ? `Read-only source browser for ${project.github_link.full_name}`
            : "Browse linked repository directories and inspect source files safely."
        }
        badge={
          <StatusBadge variant="success">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="h-3 w-3" />
              Read-Only
            </span>
          </StatusBadge>
        }
        actions={
          project?.github_link ? (
            <div className="flex flex-wrap items-center gap-2">
              {branches.length > 0 ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#10131a] px-2.5 py-1.5">
                  <GitBranch className="h-3.5 w-3.5 text-zinc-400" />
                  <select
                    aria-label="Select repository branch"
                    value={selectedRef}
                    onChange={(e) => handleBranchChange(e.target.value)}
                    className="bg-transparent font-mono text-xs text-zinc-200 focus:outline-none"
                  >
                    {branches.map((branch) => (
                      <option
                        key={branch.name}
                        value={branch.name}
                        className="bg-zinc-900 text-zinc-200"
                      >
                        {branch.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : selectedRef ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#10131a] px-3 py-1.5 font-mono text-xs text-zinc-300">
                  <GitBranch className="h-3.5 w-3.5 text-zinc-500" />
                  {selectedRef}
                </span>
              ) : null}
              <button
                type="button"
                disabled={isLoadingTree}
                onClick={() =>
                  projectId &&
                  void loadDirectory(projectId, currentPath, selectedRef || null)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingTree ? "animate-spin" : ""}`}
                />
                Refresh
              </button>
            </div>
          ) : null
        }
      />

      {pageError ? (
        <div
          role="alert"
          className={`rounded-xl border p-5 text-sm ${
            pageError.kind === "rate_limit" || pageError.kind === "reconnect"
              ? "border-amber-500/30 bg-amber-500/10 text-amber-200"
              : "border-rose-500/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-medium">
                  {pageError.kind === "rate_limit"
                    ? "GitHub API Rate Limit Reached"
                    : pageError.kind === "reconnect"
                      ? "GitHub Reconnection Required"
                      : pageError.kind === "unlinked"
                        ? "Repository Not Linked"
                        : "Unable to Load Repository"}
                </p>
                <p className="mt-1 text-xs opacity-90">{pageError.message}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {pageError.kind === "reconnect" ? (
                <Link
                  to="/settings"
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  Open Settings
                </Link>
              ) : pageError.kind === "unlinked" && projectId ? (
                <Link
                  to={`/projects/${projectId}`}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  Link Repository
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void initializeExplorer()}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
                >
                  Retry
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {project?.github_link && pageError?.kind !== "unlinked" ? (
        <div className="space-y-4">
          {/* Path breadcrumb bar */}
          <nav
            aria-label="Repository directory breadcrumb"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800/80 bg-[#10131a] px-4 py-2.5 text-xs"
          >
            <button
              type="button"
              onClick={() =>
                projectId &&
                void loadDirectory(projectId, "", selectedRef || null)
              }
              className={`rounded px-1.5 py-0.5 font-mono transition-colors ${
                currentPath === ""
                  ? "bg-indigo-500/15 font-medium text-indigo-300"
                  : "text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {project.github_link.full_name}
            </button>
            {breadcrumbs.map((crumb, idx) => (
              <span key={crumb.path} className="inline-flex items-center gap-1.5">
                <ChevronRight className="h-3.5 w-3.5 text-zinc-600" />
                <button
                  type="button"
                  onClick={() =>
                    projectId &&
                    void loadDirectory(
                      projectId,
                      crumb.path,
                      selectedRef || null,
                    )
                  }
                  className={`rounded px-1.5 py-0.5 font-mono transition-colors ${
                    idx === breadcrumbs.length - 1
                      ? "bg-indigo-500/15 font-medium text-indigo-300"
                      : "text-zinc-300 hover:bg-zinc-800"
                  }`}
                >
                  {crumb.label}
                </button>
              </span>
            ))}
          </nav>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Directory Tree Panel */}
            <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] lg:col-span-4">
              <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
                <div className="flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-indigo-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Files & Directories
                  </h2>
                </div>
                {currentPath ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!projectId) return;
                      const parent = currentPath.includes("/")
                        ? currentPath.slice(0, currentPath.lastIndexOf("/"))
                        : "";
                      void loadDirectory(projectId, parent, selectedRef || null);
                    }}
                    className="rounded border border-zinc-700/80 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
                  >
                    .. Up
                  </button>
                ) : null}
              </div>

              {isLoadingTree ? (
                <div className="p-5 text-xs text-zinc-400">
                  Loading directory entries...
                </div>
              ) : treeEntries.length === 0 ? (
                <div className="p-6 text-center text-xs text-zinc-400">
                  This directory is empty.
                </div>
              ) : (
                <ul className="divide-y divide-zinc-800/60">
                  {treeEntries.map((entry) => {
                    const isDir = entry.entry_type === "dir";
                    const isSelected = selectedFilePath === entry.path;
                    return (
                      <li key={entry.path}>
                        <button
                          type="button"
                          onClick={() => handleEntryClick(entry)}
                          className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs transition-colors ${
                            isSelected
                              ? "bg-indigo-500/15 text-indigo-200"
                              : "text-zinc-300 hover:bg-zinc-900/80"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            {isDir ? (
                              <Folder className="h-4 w-4 shrink-0 text-amber-400" />
                            ) : (
                              <FileCode2 className="h-4 w-4 shrink-0 text-zinc-400" />
                            )}
                            <span className="truncate font-mono">
                              {entry.name}
                            </span>
                          </span>
                          <span className="shrink-0 text-[11px] text-zinc-500">
                            {isDir ? "dir" : formatBytes(entry.size)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* File Content Viewer Panel */}
            <section className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#10131a] lg:col-span-8">
              {isLoadingFile ? (
                <div className="p-8 text-sm text-zinc-400">
                  Loading file preview...
                </div>
              ) : fileError ? (
                <div
                  role="alert"
                  className="m-5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200"
                >
                  {fileError.message}
                </div>
              ) : !fileData ? (
                <div className="flex flex-col items-center justify-center p-12 text-center">
                  <FileCode2 className="h-8 w-8 text-zinc-600" />
                  <p className="mt-3 text-sm font-medium text-zinc-200">
                    Select a file to inspect
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-zinc-400">
                    Browse folders on the left and click any source file to
                    view its read-only contents cleanly inside DEVRECALL.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-3.5">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-all font-mono text-sm font-medium text-zinc-100">
                          {fileData.path}
                        </span>
                        {fileData.language ? (
                          <StatusBadge variant="info">
                            {fileData.language}
                          </StatusBadge>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        {formatBytes(fileData.size)}
                        {fileData.viewable
                          ? ` · ${fileData.line_count} lines`
                          : ""}
                        {fileData.sha
                          ? ` · sha ${fileData.sha.slice(0, 7)}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyPath()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy Path
                      </button>
                      {fileData.html_url ? (
                        <a
                          href={fileData.html_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs text-indigo-300 hover:bg-zinc-800"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          GitHub
                        </a>
                      ) : null}
                    </div>
                  </div>

                  {!fileData.viewable ? (
                    <div className="m-5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-6">
                      <div className="flex items-start gap-3">
                        {fileData.is_too_large ? (
                          <HardDrive className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                        ) : (
                          <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                        )}
                        <div className="space-y-1.5">
                          <h3 className="text-sm font-medium text-amber-100">
                            {fileData.is_binary
                              ? "Binary File Safeguard"
                              : fileData.is_too_large
                                ? "Large File Safeguard"
                                : "Unsupported File Preview"}
                          </h3>
                          <p className="text-xs leading-relaxed text-amber-200/85">
                            {fileData.unsupported_reason ||
                              "This file cannot be previewed in the text viewer."}
                          </p>
                          {fileData.html_url ? (
                            <a
                              href={fileData.html_url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-amber-100 underline hover:text-white"
                            >
                              Open on GitHub
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="max-h-[65vh] overflow-auto bg-[#0b0e14] p-4 font-mono text-xs leading-6 text-zinc-200">
                      <table className="w-full border-collapse">
                        <tbody>
                          {lines.map((lineText, index) => {
                            const lineNumber = index + 1;
                            const isHighlighted =
                              highlightStart !== null &&
                              highlightEnd !== null &&
                              (!urlPath || fileData.path === urlPath) &&
                              lineNumber >= highlightStart &&
                              lineNumber <= highlightEnd;
                            return (
                              <tr
                                key={index}
                                id={`code-line-${lineNumber}`}
                                ref={(el) => {
                                  lineRowRefs.current[lineNumber] = el;
                                }}
                                className={
                                  isHighlighted
                                    ? "border-l-2 border-indigo-400 bg-indigo-500/15"
                                    : "hover:bg-zinc-900/60"
                                }
                              >
                                <td
                                  className={`w-12 select-none pr-4 text-right align-top text-[11px] ${
                                    isHighlighted
                                      ? "font-semibold text-indigo-300"
                                      : "text-zinc-600"
                                  }`}
                                >
                                  {lineNumber}
                                </td>
                                <td className="whitespace-pre text-zinc-200">
                                  {lineText || " "}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
