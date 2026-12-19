import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderGit2,
  Info,
  Save,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { Breadcrumbs } from "../components/ui/Breadcrumbs";
import {
  EXPERIENCE_TYPE_OPTIONS,
  ExperienceTypeBadge,
  HindsightSyncBadge,
  VerificationStatusBadge,
} from "../components/ui/ExperienceBadges";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useToast } from "../contexts/ToastContext";
import {
  approveIngestionCandidate,
  fetchExperience,
  fetchIngestionCandidate,
  rejectIngestionCandidate,
  updateIngestionCandidate,
} from "../services/api";
import type {
  Experience,
  ExperienceType,
  IngestionCandidate,
} from "../types/api";
import { formatFileSize } from "../utils/documentUpload";
import {
  getCandidateSourceLabel,
  getCandidateStatusMeta,
} from "../utils/statusLabels";

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString();
}

function parseTechInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
}

export function CandidateReviewPage() {
  const { candidateId } = useParams<{ candidateId: string }>();
  const { showToast } = useToast();

  const [candidate, setCandidate] = useState<IngestionCandidate | null>(null);
  const [promotedExperience, setPromotedExperience] =
    useState<Experience | null>(null);
  const [alreadyApprovedNotice, setAlreadyApprovedNotice] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [experienceType, setExperienceType] =
    useState<ExperienceType>("solution");
  const [description, setDescription] = useState("");
  const [problemContext, setProblemContext] = useState("");
  const [implementationDetails, setImplementationDetails] = useState("");
  const [technologiesInput, setTechnologiesInput] = useState("");
  const [resolution, setResolution] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");

  const [rejectReason, setRejectReason] = useState("");
  const [rejectFormOpen, setRejectFormOpen] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);

  const hydrateForm = useCallback((cand: IngestionCandidate) => {
    const draft = cand.normalized_payload;
    setTitle(draft?.title || cand.title || "");
    setExperienceType(draft?.experience_type || "solution");
    setDescription(draft?.description || "");
    setProblemContext(draft?.problem_context || "");
    setImplementationDetails(draft?.implementation_details || "");
    setTechnologiesInput((draft?.technologies || []).join(", "));
    setResolution(draft?.resolution || "");
    setReviewNotes(cand.review_notes || "");
    setRejectReason(cand.review_notes || "");
  }, []);

  const loadCandidate = useCallback(async () => {
    if (!candidateId) {
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    setActionError(null);
    try {
      const cand = await fetchIngestionCandidate(candidateId);
      setCandidate(cand);
      hydrateForm(cand);
      if (cand.status === "approved" && cand.approved_experience_id) {
        const exp = await fetchExperience(cand.approved_experience_id).catch(
          () => null,
        );
        setPromotedExperience(exp);
      } else {
        setPromotedExperience(null);
      }
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "Failed to load ingestion candidate.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [candidateId, hydrateForm]);

  useEffect(() => {
    void loadCandidate();
  }, [loadCandidate]);

  const hasUnsavedChanges = useMemo(() => {
    if (!candidate) {
      return false;
    }
    const draft = candidate.normalized_payload;
    const origTitle = draft?.title || candidate.title || "";
    const origType = draft?.experience_type || "solution";
    const origDesc = draft?.description || "";
    const origProblem = draft?.problem_context || "";
    const origImpl = draft?.implementation_details || "";
    const origTech = (draft?.technologies || []).join(", ");
    const origRes = draft?.resolution || "";
    const origNotes = candidate.review_notes || "";

    return (
      title !== origTitle ||
      experienceType !== origType ||
      description !== origDesc ||
      problemContext !== origProblem ||
      implementationDetails !== origImpl ||
      technologiesInput !== origTech ||
      resolution !== origRes ||
      reviewNotes !== origNotes
    );
  }, [
    candidate,
    title,
    experienceType,
    description,
    problemContext,
    implementationDetails,
    technologiesInput,
    resolution,
    reviewNotes,
  ]);

  const isBusy = isSaving || isApproving || isRejecting;
  const isFinalized =
    candidate?.status === "approved" || candidate?.status === "rejected";

  const validateDraftInputs = (): string | null => {
    if (title.trim().length < 3) {
      return "Title must be at least 3 characters.";
    }
    if (description.trim().length < 10) {
      return "Description must be at least 10 characters.";
    }
    return null;
  };

  const persistDraftEdits = async (): Promise<IngestionCandidate | null> => {
    if (!candidate) {
      return null;
    }
    const validationErr = validateDraftInputs();
    if (validationErr) {
      setActionError(validationErr);
      return null;
    }
    const updated = await updateIngestionCandidate(candidate.id, {
      title: title.trim(),
      experience_type: experienceType,
      description: description.trim(),
      problem_context: problemContext.trim() || null,
      implementation_details: implementationDetails.trim() || null,
      technologies: parseTechInput(technologiesInput),
      resolution: resolution.trim() || null,
      review_notes: reviewNotes.trim() || null,
    });
    setCandidate(updated);
    hydrateForm(updated);
    return updated;
  };

  const handleSaveDraft = async () => {
    if (!candidate || isBusy || isFinalized) {
      return;
    }
    setIsSaving(true);
    setActionError(null);
    try {
      const updated = await persistDraftEdits();
      if (updated) {
        showToast(
          candidate.status === "failed"
            ? "Draft saved and moved to Pending Review."
            : "Candidate draft saved.",
          "success",
        );
      }
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to save draft changes.";
      setActionError(msg);
      showToast(msg, "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleApprove = async () => {
    if (!candidate || isBusy || candidate.status !== "pending_review") {
      return;
    }
    setIsApproving(true);
    setActionError(null);
    try {
      let currentCandidate = candidate;
      if (hasUnsavedChanges) {
        const saved = await persistDraftEdits();
        if (!saved) {
          setIsApproving(false);
          return;
        }
        currentCandidate = saved;
      }

      const resp = await approveIngestionCandidate(
        currentCandidate.id,
        reviewNotes.trim() || undefined,
      );
      setCandidate(resp.candidate);
      hydrateForm(resp.candidate);
      setPromotedExperience(resp.experience);
      setAlreadyApprovedNotice(resp.already_approved);
      showToast(
        resp.already_approved
          ? "Candidate was already approved; loaded existing memory."
          : "Approved and promoted to Engineering Memories (Unverified).",
        "success",
      );
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Failed to approve ingestion candidate.";
      setActionError(msg);
      showToast(msg, "error");
    } finally {
      setIsApproving(false);
    }
  };

  const handleReject = async () => {
    if (!candidate || isBusy || candidate.status === "approved") {
      return;
    }
    setIsRejecting(true);
    setActionError(null);
    try {
      const updated = await rejectIngestionCandidate(
        candidate.id,
        rejectReason.trim() || undefined,
      );
      setCandidate(updated);
      hydrateForm(updated);
      setRejectFormOpen(false);
      showToast("Candidate rejected.", "success");
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Failed to reject ingestion candidate.";
      setActionError(msg);
      showToast(msg, "error");
    } finally {
      setIsRejecting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
        Loading candidate details...
      </div>
    );
  }

  if (loadError || !candidate) {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-200"
        >
          {loadError || "Ingestion candidate not found."}
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/inbox"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Knowledge Inbox
          </Link>
          <button
            type="button"
            onClick={() => void loadCandidate()}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const statusMeta = getCandidateStatusMeta(candidate.status);
  const inboxReturnHref = `/inbox?projectId=${encodeURIComponent(candidate.project_id)}`;
  const docMeta = candidate.document_metadata ?? null;
  const isMergedPrHint =
    candidate.source_type === "github_pr" &&
    candidate.raw_content.toLowerCase().includes("not verification");

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Knowledge Inbox", to: inboxReturnHref },
          {
            label: candidate.project_name,
            to: `/projects/${candidate.project_id}`,
          },
          { label: candidate.title || "Candidate Review" },
        ]}
      />

      <PageHeader
        title={candidate.title || "Candidate Draft Review"}
        description="Inspect source provenance, verify or refine normalized fields, and approve or reject promotion into Engineering Memories."
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge
              variant={statusMeta.variant}
              title={statusMeta.description}
            >
              {statusMeta.label}
            </StatusBadge>
            <StatusBadge variant="neutral">
              {getCandidateSourceLabel(candidate.source_type)}
            </StatusBadge>
          </div>
        }
        actions={
          <Link
            to={inboxReturnHref}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Knowledge Inbox
          </Link>
        }
      />

      {/* Status & Warning Banners */}
      {candidate.status === "failed" ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200 space-y-1"
        >
          <p className="font-semibold">
            AI normalization failed — submitted source content was preserved
          </p>
          <p>{candidate.normalization_error}</p>
          <p className="text-rose-100/80">
            Fill in the required draft fields below (Title, Experience Type, and
            Description) and click{" "}
            <strong>Save Draft &amp; Move to Pending Review</strong> to recover.
          </p>
        </div>
      ) : null}

      {candidate.duplicate_warning?.has_duplicate ? (
        <div
          role="note"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-2"
        >
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">
                Duplicate Warning ({candidate.duplicate_warning.match_reason})
              </p>
              <p>{candidate.duplicate_warning.message}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pl-6">
            {candidate.duplicate_warning.existing_experience_id ? (
              <Link
                to={`/memories?experienceId=${encodeURIComponent(candidate.duplicate_warning.existing_experience_id)}`}
                className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/30"
              >
                Inspect Existing Memory
                <ExternalLink className="h-3 w-3" />
              </Link>
            ) : null}
            {candidate.duplicate_warning.existing_candidate_id ? (
              <Link
                to={`/inbox/${encodeURIComponent(candidate.duplicate_warning.existing_candidate_id)}`}
                className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/30"
              >
                Inspect Matching Candidate
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      {candidate.status === "rejected" ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200 space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <XCircle className="h-4 w-4" />
            Candidate Rejected — Not Stored as Permanent Engineering Memory
          </div>
          {candidate.review_notes ? (
            <p>Review notes: {candidate.review_notes}</p>
          ) : (
            <p className="text-rose-100/80">
              No rejection notes were recorded. Reviewed at{" "}
              {formatDateTime(candidate.reviewed_at)}.
            </p>
          )}
        </div>
      ) : null}

      {candidate.status === "approved" && promotedExperience ? (
        <section
          aria-label="Approved Engineering Memory"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 space-y-3"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                  <CheckCircle2 className="h-4 w-4" />
                  {alreadyApprovedNotice
                    ? "Already Approved — Linked Engineering Memory"
                    : "Approved & Saved to Engineering Memories"}
                </span>
                <ExperienceTypeBadge type={promotedExperience.experience_type} />
                <VerificationStatusBadge
                  status={promotedExperience.verification_status}
                />
                <HindsightSyncBadge
                  status={promotedExperience.hindsight_sync_status}
                />
              </div>
              <h2 className="text-base font-semibold text-zinc-100">
                {promotedExperience.title}
              </h2>
              <p className="text-xs text-zinc-300">
                {promotedExperience.hindsight_sync_status === "synced"
                  ? "Synchronized with Hindsight persistent memory."
                  : promotedExperience.hindsight_sync_status === "failed"
                    ? `Saved safely in SQLite; Hindsight sync queued for retry (${promotedExperience.hindsight_sync_error || "pending retry"}).`
                    : "Saved in SQLite; Hindsight memory synchronization is pending."}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              <Link
                to={`/memories?experienceId=${encodeURIComponent(promotedExperience.id)}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
              >
                Open in Engineering Memories
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              <Link
                to={`/projects/${promotedExperience.project_id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Open Project
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Editable Normalized Draft Column */}
        <section className="space-y-4 rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-100">
                  Structured Draft Fields
                </h2>
                {docMeta && candidate.normalized_payload ? (
                  <StatusBadge variant="info">
                    AI-Normalized Draft
                  </StatusBadge>
                ) : null}
              </div>
              <p className="text-xs text-zinc-400">
                {isFinalized
                  ? "This candidate has been finalized and can no longer be edited."
                  : docMeta
                    ? "Compare these editable structured fields against the uploaded document extract on the right. Approved memories start Unverified."
                    : "Verify accuracy before approval. Approved memories start Unverified."}
              </p>
            </div>
            {hasUnsavedChanges && !isFinalized ? (
              <StatusBadge variant="warning">Unsaved Edits</StatusBadge>
            ) : null}
          </div>

          {actionError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{actionError}</span>
            </div>
          ) : null}

          {isMergedPrHint ? (
            <p className="rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-[11px] text-zinc-400">
              Note: Merging or closing a pull request does not verify that a
              solution passed runtime testing. Approved PR drafts stay Unverified
              until tested.
            </p>
          ) : null}

          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="review-title"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Title *
                </label>
                <input
                  id="review-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={isFinalized || isBusy}
                  placeholder="Missing title — enter concise lesson title"
                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="review-type"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Experience Type *
                </label>
                <select
                  id="review-type"
                  value={experienceType}
                  onChange={(e) =>
                    setExperienceType(e.target.value as ExperienceType)
                  }
                  disabled={isFinalized || isBusy}
                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                >
                  {EXPERIENCE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="review-description"
                className="block text-xs font-medium text-zinc-300"
              >
                Description *
              </label>
              <textarea
                id="review-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isFinalized || isBusy}
                placeholder="Missing description — summarize the core engineering takeaway"
                className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="review-problem"
                className="block text-xs font-medium text-zinc-300"
              >
                Problem Context
              </label>
              <textarea
                id="review-problem"
                rows={2}
                value={problemContext}
                onChange={(e) => setProblemContext(e.target.value)}
                disabled={isFinalized || isBusy}
                placeholder="Not specified in source"
                className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="review-implementation"
                className="block text-xs font-medium text-zinc-300"
              >
                Implementation Details
              </label>
              <textarea
                id="review-implementation"
                rows={3}
                value={implementationDetails}
                onChange={(e) => setImplementationDetails(e.target.value)}
                disabled={isFinalized || isBusy}
                placeholder="Not specified in source"
                className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="review-tech"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Technologies (comma-separated)
                </label>
                <input
                  id="review-tech"
                  type="text"
                  value={technologiesInput}
                  onChange={(e) => setTechnologiesInput(e.target.value)}
                  disabled={isFinalized || isBusy}
                  placeholder="Not specified in source"
                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="review-resolution"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Resolution / Outcome Notes
                </label>
                <input
                  id="review-resolution"
                  type="text"
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                  disabled={isFinalized || isBusy}
                  placeholder="No resolution recorded yet"
                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="review-notes"
                className="block text-xs font-medium text-zinc-300"
              >
                Review Notes (optional)
              </label>
              <input
                id="review-notes"
                type="text"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                disabled={isFinalized || isBusy}
                placeholder="Context for why this candidate was edited, approved, or rejected"
                className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          {!isFinalized ? (
            <div className="space-y-3 border-t border-zinc-800/80 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSaveDraft()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {isSaving
                    ? "Saving..."
                    : candidate.status === "failed"
                      ? "Save Draft & Move to Pending Review"
                      : "Save Draft Changes"}
                </button>

                {candidate.status === "pending_review" ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleApprove()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {isApproving ? "Approving..." : "Approve & Remember"}
                  </button>
                ) : null}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setRejectFormOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Reject Candidate
                </button>
              </div>

              {rejectFormOpen ? (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-3.5 space-y-2.5">
                  <label
                    htmlFor="reject-reason-input"
                    className="block text-xs font-medium text-rose-200"
                  >
                    Rejection Reason (optional)
                  </label>
                  <input
                    id="reject-reason-input"
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="e.g. Duplicate lesson or insufficient context"
                    className="w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReject()}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      {isRejecting ? "Rejecting..." : "Confirm Rejection"}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setRejectFormOpen(false)}
                      className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        {/* Provenance & Raw Source Column */}
        <aside className="space-y-4 rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 lg:col-span-5">
          <h2 className="border-b border-zinc-800/80 pb-3 text-sm font-semibold text-zinc-100">
            {docMeta
              ? "Document Provenance & Extracted Source"
              : "Source Provenance & Raw Notes"}
          </h2>

          {docMeta ? (
            <section
              aria-label="Document Provenance"
              className="space-y-2.5 rounded-lg border border-indigo-500/20 bg-[#090b0f] p-3.5 text-xs"
            >
              <div className="flex items-center gap-1.5 font-medium text-indigo-200">
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>Uploaded Document Provenance</span>
              </div>
              <dl className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-400">Original Filename</dt>
                  <dd className="font-mono text-zinc-100 break-all text-right">
                    {docMeta.original_filename}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-400">Document Type</dt>
                  <dd className="text-zinc-200 text-right">
                    .{docMeta.document_type.toUpperCase()} ({docMeta.mime_type})
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-400">File Size</dt>
                  <dd className="text-zinc-200 text-right">
                    {formatFileSize(docMeta.size_bytes)} (
                    {docMeta.size_bytes.toLocaleString()} bytes)
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-400">Extracted At</dt>
                  <dd className="text-zinc-200 text-right">
                    {formatDateTime(docMeta.uploaded_at)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-400">Extracted Characters</dt>
                  <dd className="text-zinc-200 text-right">
                    {docMeta.extracted_chars.toLocaleString()} chars
                  </dd>
                </div>
                {docMeta.page_count !== null &&
                docMeta.page_count !== undefined ? (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-zinc-400">PDF Pages</dt>
                    <dd className="text-zinc-200 text-right">
                      {docMeta.page_count}{" "}
                      {docMeta.page_count === 1 ? "page" : "pages"}
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-400">Document SHA-256</dt>
                  <dd
                    className="font-mono text-zinc-400 text-right"
                    title={docMeta.document_sha256}
                  >
                    {docMeta.document_sha256.slice(0, 12)}...
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-zinc-400">Document ID</dt>
                  <dd
                    className="font-mono text-zinc-400 text-right break-all"
                    title={docMeta.document_id}
                  >
                    {docMeta.document_id}
                  </dd>
                </div>
              </dl>
            </section>
          ) : null}

          {docMeta?.truncated ? (
            <div
              role="note"
              className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Truncation Warning: Document extraction exceeded the server
                character or page limit. Review the extracted excerpt carefully
                before approving.
              </span>
            </div>
          ) : null}

          <dl className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-400">Project</dt>
              <dd>
                <Link
                  to={`/projects/${candidate.project_id}`}
                  className="inline-flex items-center gap-1 font-medium text-indigo-300 hover:text-indigo-200"
                >
                  <FolderGit2 className="h-3.5 w-3.5" />
                  {candidate.project_name}
                </Link>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-400">Source Type</dt>
              <dd className="text-zinc-200">
                {getCandidateSourceLabel(candidate.source_type)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-400">Source Ref</dt>
              <dd className="font-mono text-zinc-300 break-all">
                {candidate.source_ref || "—"}
              </dd>
            </div>
            {candidate.source_url &&
            candidate.source_url.startsWith("https://") ? (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Source URL</dt>
                <dd>
                  <a
                    href={candidate.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200"
                  >
                    Open Source
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-400">Content Hash</dt>
              <dd className="font-mono text-zinc-400">
                {candidate.content_hash.slice(0, 12)}...
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-zinc-400">Created</dt>
              <dd className="text-zinc-300">
                {formatDateTime(candidate.created_at)}
              </dd>
            </div>
            {candidate.reviewed_at ? (
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-400">Reviewed</dt>
                <dd className="text-zinc-300">
                  {formatDateTime(candidate.reviewed_at)}
                </dd>
              </div>
            ) : null}
          </dl>

          {candidate.confidence ? (
            <div className="rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-medium text-indigo-200">
                <Info className="h-3.5 w-3.5" />
                <span>AI Confidence: {candidate.confidence}</span>
              </div>
              <p className="text-[11px] text-zinc-400">
                Informational indicator of source clarity only. It never proves
                correctness or runtime testing.
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5 pt-1">
            <h3 className="text-xs font-medium text-zinc-300">
              {docMeta
                ? "Uploaded Document Extract (Sanitized Source — Read-Only)"
                : "Sanitized Source Content (Read-Only)"}
            </h3>
            {docMeta ? (
              <p className="text-[11px] text-zinc-400">
                Extracted verbatim from the uploaded file with secrets scrubbed,
                separate from AI-generated draft fields.
              </p>
            ) : null}
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-800 bg-[#090b0f] p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
              {candidate.raw_content}
            </pre>
          </div>
        </aside>
      </div>
    </div>
  );
}
