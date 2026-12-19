import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  FileUp,
  FolderGit2,
  GitPullRequest,
  Inbox,
  Plus,
  RefreshCw,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CaptureKnowledgeModal } from "../components/ingestion/CaptureKnowledgeModal";
import { UploadDocumentModal } from "../components/ingestion/UploadDocumentModal";
import { Breadcrumbs } from "../components/ui/Breadcrumbs";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useToast } from "../contexts/ToastContext";
import {
  fetchProjectIngestionCandidates,
  fetchProjects,
} from "../services/api";
import type {
  IngestionCandidate,
  IngestionCandidateStatus,
  Project,
} from "../types/api";
import { formatFileSize } from "../utils/documentUpload";
import {
  getCandidateSourceLabel,
  getCandidateStatusMeta,
} from "../utils/statusLabels";

const PAGE_SIZE = 12;

const STATUS_TABS: Array<{
  value: IngestionCandidateStatus | "";
  label: string;
}> = [
  { value: "", label: "All Candidates" },
  { value: "pending_review", label: "Pending Review" },
  { value: "failed", label: "Failed Normalization" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleDateString();
}

export function KnowledgeInboxPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlProjectId = searchParams.get("projectId") ?? "";
  const urlStatusRaw = searchParams.get("status") ?? "";
  const urlStatus: IngestionCandidateStatus | "" =
    urlStatusRaw === "pending_review" ||
    urlStatusRaw === "failed" ||
    urlStatusRaw === "approved" ||
    urlStatusRaw === "rejected"
      ? urlStatusRaw
      : "";
  const urlPageRaw = Number.parseInt(searchParams.get("page") ?? "1", 10);
  const initialPage = Number.isFinite(urlPageRaw) && urlPageRaw > 0 ? urlPageRaw : 1;

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState(urlProjectId);
  const [statusFilter, setStatusFilter] = useState<
    IngestionCandidateStatus | ""
  >(urlStatus);
  const [page, setPage] = useState(initialPage);

  const [candidates, setCandidates] = useState<IngestionCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  const updateUrl = useCallback(
    (nextProjectId: string, nextStatus: string, nextPage: number) => {
      const next = new URLSearchParams();
      if (nextProjectId) {
        next.set("projectId", nextProjectId);
      }
      if (nextStatus) {
        next.set("status", nextStatus);
      }
      if (nextPage > 1) {
        next.set("page", String(nextPage));
      }
      setSearchParams(next, { replace: true });
    },
    [setSearchParams],
  );

  const loadProjects = useCallback(async () => {
    setIsLoadingProjects(true);
    setErrorMessage(null);
    try {
      const resp = await fetchProjects(1, 100);
      setProjects(resp.items);
      const resolved =
        urlProjectId && resp.items.some((p) => p.id === urlProjectId)
          ? urlProjectId
          : (resp.items[0]?.id ?? "");
      setSelectedProjectId(resolved);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to load projects.",
      );
    } finally {
      setIsLoadingProjects(false);
    }
  }, [urlProjectId]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const loadCandidates = useCallback(
    async (projectId: string, filterStatus: IngestionCandidateStatus | "", targetPage: number) => {
      if (!projectId) {
        setCandidates([]);
        setTotal(0);
        return;
      }
      setIsLoadingCandidates(true);
      setErrorMessage(null);
      try {
        const resp = await fetchProjectIngestionCandidates(projectId, {
          status: filterStatus,
          page: targetPage,
          pageSize: PAGE_SIZE,
        });
        setCandidates(resp.items);
        setTotal(resp.total);
        setPage(resp.page);
      } catch (error) {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Failed to load knowledge inbox candidates.",
        );
      } finally {
        setIsLoadingCandidates(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!isLoadingProjects && selectedProjectId) {
      void loadCandidates(selectedProjectId, statusFilter, page);
    }
  }, [isLoadingProjects, selectedProjectId, statusFilter, page, loadCandidates]);

  const handleProjectChange = (nextProjectId: string) => {
    setSelectedProjectId(nextProjectId);
    setPage(1);
    updateUrl(nextProjectId, statusFilter, 1);
  };

  const handleStatusChange = (nextStatus: IngestionCandidateStatus | "") => {
    setStatusFilter(nextStatus);
    setPage(1);
    updateUrl(selectedProjectId, nextStatus, 1);
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    updateUrl(selectedProjectId, statusFilter, nextPage);
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const selectedProject =
    projects.find((p) => p.id === selectedProjectId) ?? null;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Engineering Memories", to: "/memories" },
          { label: "Knowledge Inbox" },
        ]}
      />

      <PageHeader
        title="Knowledge Inbox"
        description="Collect engineering notes or pull request drafts, review extracted details, and explicitly approve memories before saving."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {selectedProject?.github_link ? (
              <Link
                to={`/projects/${selectedProject.id}/pull-requests`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                Draft from PR
              </Link>
            ) : null}
            <button
              type="button"
              disabled={projects.length === 0}
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-50"
            >
              <FileUp className="h-3.5 w-3.5 text-indigo-400" />
              Upload Document
            </button>
            <button
              type="button"
              disabled={projects.length === 0}
              onClick={() => setCaptureOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Capture Knowledge
            </button>
          </div>
        }
      />

      {/* Project & Status Filter Controls */}
      <section className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#10131a] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor="inbox-project-filter"
              className="text-xs font-medium text-zinc-400"
            >
              Project Inbox
            </label>
            <select
              id="inbox-project-filter"
              aria-label="Filter inbox by project"
              value={selectedProjectId}
              onChange={(e) => handleProjectChange(e.target.value)}
              disabled={isLoadingProjects || projects.length === 0}
              className="rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-1.5 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              {projects.length === 0 ? (
                <option value="">No projects available</option>
              ) : null}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={!selectedProjectId || isLoadingCandidates}
            onClick={() =>
              void loadCandidates(selectedProjectId, statusFilter, page)
            }
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoadingCandidates ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Candidate status filter"
          className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-3"
        >
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.label}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleStatusChange(tab.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-indigo-600 text-white"
                    : "border border-zinc-800 bg-[#090b0f] text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {errorMessage ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          {selectedProjectId ? (
            <button
              type="button"
              onClick={() =>
                void loadCandidates(selectedProjectId, statusFilter, page)
              }
              className="self-start rounded-lg border border-rose-500/40 bg-rose-500/20 px-3 py-1.5 font-medium text-rose-100 hover:bg-rose-500/30 sm:self-auto"
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {isLoadingProjects ? (
        <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
          Loading workspace projects...
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
          <FolderGit2 className="mx-auto h-8 w-8 text-zinc-600" />
          <p className="mt-3 text-sm font-medium text-zinc-200">
            Create a project first to collect engineering knowledge candidates
          </p>
          <Link
            to="/projects"
            className="mt-4 inline-flex items-center rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
          >
            Go to Projects
          </Link>
        </div>
      ) : isLoadingCandidates ? (
        <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
          Loading knowledge candidates...
        </div>
      ) : candidates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
          <Inbox className="mx-auto h-8 w-8 text-zinc-600" />
          <p className="mt-3 text-sm font-medium text-zinc-200">
            {statusFilter
              ? `No ${getCandidateStatusMeta(statusFilter).label.toLowerCase()} candidates found`
              : `No ingestion candidates for ${selectedProject?.name || "this project"} yet`}
          </p>
          <p className="mt-1 text-xs text-zinc-400">
            Capture engineering notes, upload a technical document (.md, .txt,
            .pdf), or turn a reviewed pull request into a draft before promoting
            it to Engineering Memories.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
            >
              <FileUp className="h-3.5 w-3.5 text-indigo-400" />
              Upload Document (.md, .txt, .pdf)
            </button>
            <button
              type="button"
              onClick={() => setCaptureOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Capture Engineering Knowledge
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {candidates.map((cand) => {
            const statusMeta = getCandidateStatusMeta(cand.status);
            const sourceLabel = getCandidateSourceLabel(cand.source_type);
            const displayTitle =
              cand.title ||
              cand.normalized_payload?.title ||
              (cand.status === "failed"
                ? "Normalization failed — manual draft recovery needed"
                : "Untitled draft candidate");
            const reviewHref = `/inbox/${encodeURIComponent(cand.id)}`;
            const previewText =
              cand.normalized_payload?.description || cand.raw_content;

            return (
              <article
                key={cand.id}
                className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-4 sm:p-5 transition-colors hover:border-zinc-700/80"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        variant={statusMeta.variant}
                        title={statusMeta.description}
                      >
                        {statusMeta.label}
                      </StatusBadge>
                      <StatusBadge variant="neutral">{sourceLabel}</StatusBadge>
                      {cand.source_ref ? (
                        <code className="rounded border border-zinc-800 bg-[#090b0f] px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                          {cand.source_ref}
                        </code>
                      ) : null}
                      {cand.document_metadata ? (
                        <span className="inline-flex items-center rounded-md border border-zinc-800 bg-[#090b0f] px-2 py-0.5 text-[11px] text-zinc-300">
                          .{cand.document_metadata.document_type.toUpperCase()} •{" "}
                          {formatFileSize(cand.document_metadata.size_bytes)}
                          {cand.document_metadata.page_count !== null
                            ? ` • ${cand.document_metadata.page_count}p`
                            : ""}
                        </span>
                      ) : null}
                      {cand.document_metadata?.truncated ? (
                        <StatusBadge
                          variant="warning"
                          title="Extracted document text exceeded server limits and was truncated."
                        >
                          Truncated Extract
                        </StatusBadge>
                      ) : null}
                      <Link
                        to={`/projects/${cand.project_id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                      >
                        <FolderGit2 className="h-3 w-3 text-indigo-400" />
                        {cand.project_name}
                      </Link>
                      {cand.confidence ? (
                        <StatusBadge
                          variant="info"
                          title="AI confidence reflects source clarity only; never certifies verification."
                        >
                          AI confidence: {cand.confidence}
                        </StatusBadge>
                      ) : null}
                      {cand.duplicate_warning?.has_duplicate ? (
                        <StatusBadge
                          variant="warning"
                          title={
                            cand.duplicate_warning.message ||
                            "Potential duplicate detected."
                          }
                        >
                          Possible Duplicate
                        </StatusBadge>
                      ) : null}
                      <span className="text-xs text-zinc-500">
                        Created {formatDate(cand.created_at)}
                      </span>
                    </div>

                    <Link
                      to={reviewHref}
                      className="block text-base font-medium text-zinc-100 hover:text-indigo-300 break-words"
                    >
                      {displayTitle}
                    </Link>

                    <p className="line-clamp-2 text-xs leading-relaxed text-zinc-300">
                      {previewText}
                    </p>

                    {cand.status === "failed" && cand.normalization_error ? (
                      <p className="rounded-lg border border-rose-500/25 bg-rose-500/5 px-3 py-1.5 text-xs text-rose-200">
                        Normalization error: {cand.normalization_error}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {cand.status === "approved" &&
                    cand.approved_experience_id ? (
                      <Link
                        to={`/memories?experienceId=${encodeURIComponent(cand.approved_experience_id)}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
                      >
                        View Memory
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    ) : null}
                    <Link
                      to={reviewHref}
                      className="inline-flex items-center rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
                    >
                      {cand.status === "pending_review"
                        ? "Review & Approve"
                        : cand.status === "failed"
                          ? "Recover Draft"
                          : "Inspect"}
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}

          {/* Pagination */}
          {total > PAGE_SIZE ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-[#10131a] px-4 py-3 text-xs text-zinc-400">
              <span>
                Page {page} of {totalPages} ({total} total candidates)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => handlePageChange(page - 1)}
                  className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => handlePageChange(page + 1)}
                  className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      <UploadDocumentModal
        isOpen={uploadOpen}
        projects={projects}
        defaultProjectId={selectedProjectId}
        onClose={() => setUploadOpen(false)}
        onUploaded={(candidate) => {
          showToast(
            "Document extracted and staged in Knowledge Inbox for review.",
            "success",
          );
          const nextStatus: IngestionCandidateStatus | "" =
            statusFilter === "approved" ||
            statusFilter === "rejected" ||
            statusFilter === "failed"
              ? ""
              : statusFilter;
          const sameView =
            candidate.project_id === selectedProjectId &&
            nextStatus === statusFilter &&
            page === 1;
          setSelectedProjectId(candidate.project_id);
          setStatusFilter(nextStatus);
          setPage(1);
          updateUrl(candidate.project_id, nextStatus, 1);
          if (sameView) {
            void loadCandidates(candidate.project_id, nextStatus, 1);
          }
        }}
        onFailedPreserved={(_candidateId, pid) => {
          showToast(
            "AI normalization failed, but your extracted document was saved in Failed Normalization.",
            "error",
          );
          const sameView =
            pid === selectedProjectId && statusFilter === "failed" && page === 1;
          setSelectedProjectId(pid);
          setStatusFilter("failed");
          setPage(1);
          updateUrl(pid, "failed", 1);
          if (sameView) {
            void loadCandidates(pid, "failed", 1);
          }
        }}
      />

      <CaptureKnowledgeModal
        isOpen={captureOpen}
        projects={projects}
        defaultProjectId={selectedProjectId}
        onClose={() => setCaptureOpen(false)}
        onCreated={(candidate) => {
          showToast("Candidate added to Knowledge Inbox for review.", "success");
          navigate(`/inbox/${encodeURIComponent(candidate.id)}`);
        }}
        onFailedPreserved={(_candidateId, pid) => {
          showToast(
            "AI normalization failed, but your raw notes were saved in Failed Normalization.",
            "error",
          );
          if (pid === selectedProjectId) {
            setStatusFilter("failed");
            setPage(1);
            updateUrl(pid, "failed", 1);
            void loadCandidates(pid, "failed", 1);
          }
        }}
      />
    </div>
  );
}
