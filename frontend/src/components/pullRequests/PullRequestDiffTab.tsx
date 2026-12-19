import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Code2,
  FileDiff,
  FolderSearch,
  Layers,
  Search,
} from "lucide-react";
import { Link } from "react-router-dom";
import type { PullRequestChangedFile } from "../../types/api";
import { StatusBadge } from "../ui/StatusBadge";
import { DiffPatchViewer } from "./DiffPatchViewer";

interface PullRequestDiffTabProps {
  projectId: string;
  baseRef: string;
  changedFiles: PullRequestChangedFile[];
  totalAdditions: number;
  totalDeletions: number;
  selectedFilename: string | null;
  onSelectFilename: (filename: string) => void;
}

function getFileStatusVariant(
  status: string,
): "success" | "error" | "info" | "warning" | "neutral" {
  switch (status.toLowerCase()) {
    case "added":
      return "success";
    case "removed":
    case "deleted":
      return "error";
    case "modified":
      return "info";
    case "renamed":
    case "copied":
      return "warning";
    default:
      return "neutral";
  }
}

export function PullRequestDiffTab({
  projectId,
  baseRef,
  changedFiles,
  totalAdditions,
  totalDeletions,
  selectedFilename,
  onSelectFilename,
}: PullRequestDiffTabProps) {
  const [fileFilter, setFileFilter] = useState("");
  const [viewMode, setViewMode] = useState<"focused" | "all">("focused");

  const filteredFiles = useMemo(() => {
    const query = fileFilter.trim().toLowerCase();
    if (!query) {
      return changedFiles;
    }
    return changedFiles.filter((file) =>
      file.filename.toLowerCase().includes(query),
    );
  }, [changedFiles, fileFilter]);

  const activeFile = useMemo(() => {
    if (filteredFiles.length === 0) {
      return null;
    }
    const found = filteredFiles.find((f) => f.filename === selectedFilename);
    return found ?? filteredFiles[0];
  }, [filteredFiles, selectedFilename]);

  useEffect(() => {
    if (
      activeFile &&
      activeFile.filename !== selectedFilename &&
      filteredFiles.length > 0
    ) {
      onSelectFilename(activeFile.filename);
    }
  }, [activeFile, filteredFiles.length, onSelectFilename, selectedFilename]);

  const activeIndex = activeFile
    ? filteredFiles.findIndex((f) => f.filename === activeFile.filename)
    : -1;

  const handleStepFile = (delta: -1 | 1) => {
    if (filteredFiles.length === 0 || activeIndex < 0) {
      return;
    }
    const nextIndex = Math.max(
      0,
      Math.min(filteredFiles.length - 1, activeIndex + delta),
    );
    onSelectFilename(filteredFiles[nextIndex].filename);
  };

  if (changedFiles.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-8 text-center">
        <FileDiff className="mx-auto h-7 w-7 text-zinc-600" />
        <p className="mt-2.5 text-sm font-medium text-zinc-200">
          No changed files returned for this pull request
        </p>
        <p className="mt-1 text-xs text-zinc-400">
          GitHub reported zero changed files or omitted the file diff list.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Changed Files Navigator Card */}
      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 space-y-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <FileDiff className="h-4 w-4 text-indigo-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Changed Files ({changedFiles.length})
            </h3>
            <span className="font-mono text-[11px] text-emerald-300">
              +{totalAdditions}
            </span>
            <span className="font-mono text-[11px] text-rose-300">
              -{totalDeletions}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Filter files..."
                aria-label="Filter changed files"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-2.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() =>
                setViewMode((prev) => (prev === "focused" ? "all" : "focused"))
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <Layers className="h-3.5 w-3.5 text-indigo-400" />
              {viewMode === "focused" ? "Show All Stacked" : "Single File View"}
            </button>
          </div>
        </div>

        {filteredFiles.length === 0 ? (
          <p className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs text-zinc-400">
            No changed files match "{fileFilter}".
          </p>
        ) : (
          <div className="max-h-48 divide-y divide-zinc-800/60 overflow-y-auto rounded-lg border border-zinc-800/80 bg-zinc-950/60">
            {filteredFiles.map((file) => {
              const isSelected =
                viewMode === "focused" && activeFile?.filename === file.filename;
              return (
                <button
                  key={file.filename}
                  type="button"
                  onClick={() => {
                    onSelectFilename(file.filename);
                    setViewMode("focused");
                  }}
                  className={`flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? "bg-indigo-500/15 text-zinc-100"
                      : "text-zinc-300 hover:bg-zinc-900/80"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <StatusBadge variant={getFileStatusVariant(file.status)}>
                      {file.status}
                    </StatusBadge>
                    <span className="truncate font-mono text-[11px]">
                      {file.filename}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                    <span className="text-emerald-300">+{file.additions}</span>
                    <span className="text-rose-300">-{file.deletions}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Diff Display */}
      {viewMode === "focused" && activeFile ? (
        <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 space-y-3">
          <div className="flex flex-col gap-2.5 border-b border-zinc-800/80 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge variant={getFileStatusVariant(activeFile.status)}>
                  {activeFile.status}
                </StatusBadge>
                <span className="break-all font-mono text-xs font-medium text-zinc-100">
                  {activeFile.filename}
                </span>
              </div>
              <p className="font-mono text-[11px] text-zinc-400">
                File {activeIndex + 1} of {filteredFiles.length} ·{" "}
                <span className="text-emerald-300">
                  +{activeFile.additions} added
                </span>{" "}
                /{" "}
                <span className="text-rose-300">
                  -{activeFile.deletions} removed
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeFile.status !== "removed" ? (
                <Link
                  to={`/projects/${projectId}/repository?path=${encodeURIComponent(activeFile.filename)}&ref=${encodeURIComponent(baseRef)}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-indigo-300 hover:bg-zinc-800"
                >
                  <FolderSearch className="h-3.5 w-3.5" />
                  Base File in Explorer
                </Link>
              ) : null}
              <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-950">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  onClick={() => handleStepFile(-1)}
                  aria-label="Previous changed file"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev
                </button>
                <span className="border-x border-zinc-800 px-2 py-1 font-mono text-[11px] text-zinc-400">
                  {activeIndex + 1}/{filteredFiles.length}
                </span>
                <button
                  type="button"
                  disabled={activeIndex >= filteredFiles.length - 1}
                  onClick={() => handleStepFile(1)}
                  aria-label="Next changed file"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          <DiffPatchViewer
            filename={activeFile.filename}
            patchPreview={activeFile.patch_preview}
            patchRedactedReason={activeFile.patch_redacted_reason}
          />
        </div>
      ) : viewMode === "all" && filteredFiles.length > 0 ? (
        <div className="space-y-4">
          {filteredFiles.map((file) => (
            <div
              key={file.filename}
              className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Code2 className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                  <span className="break-all font-mono text-xs font-medium text-zinc-100">
                    {file.filename}
                  </span>
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <StatusBadge variant={getFileStatusVariant(file.status)}>
                    {file.status}
                  </StatusBadge>
                  <span className="text-emerald-300">+{file.additions}</span>
                  <span className="text-rose-300">-{file.deletions}</span>
                </div>
              </div>
              <DiffPatchViewer
                filename={file.filename}
                patchPreview={file.patch_preview}
                patchRedactedReason={file.patch_redacted_reason}
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
