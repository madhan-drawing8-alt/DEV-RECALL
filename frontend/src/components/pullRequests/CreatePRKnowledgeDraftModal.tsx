import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, BookmarkPlus, Sparkles, X } from "lucide-react";
import { Link } from "react-router-dom";
import { ApiClientError, createIngestionCandidate } from "../../services/api";
import type {
  IngestionCandidate,
  PullRequestDetailResponse,
} from "../../types/api";

interface CreatePRKnowledgeDraftModalProps {
  isOpen: boolean;
  projectId: string;
  prDetail: PullRequestDetailResponse | null;
  onClose: () => void;
  onCreated: (candidate: IngestionCandidate) => void;
  onFailedPreserved: (candidateId: string) => void;
}

export function CreatePRKnowledgeDraftModal({
  isOpen,
  projectId,
  prDetail,
  onClose,
  onCreated,
  onFailedPreserved,
}: CreatePRKnowledgeDraftModalProps) {
  const [includeDiffs, setIncludeDiffs] = useState(true);
  const [normalizeWithAi, setNormalizeWithAi] = useState(true);
  const [allowPrivateDisclosure, setAllowPrivateDisclosure] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preservedFailedCandidateId, setPreservedFailedCandidateId] = useState<
    string | null
  >(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setIncludeDiffs(true);
    setNormalizeWithAi(true);
    setAllowPrivateDisclosure(false);
    setErrorMessage(null);
    setPreservedFailedCandidateId(null);
  }, [isOpen, prDetail?.number]);

  if (!isOpen || !prDetail) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setPreservedFailedCandidateId(null);

    try {
      const candidate = await createIngestionCandidate(projectId, {
        source_type: "github_pr",
        pr_number: prDetail.number,
        include_pr_diffs: includeDiffs,
        normalize_with_ai: normalizeWithAi,
        allow_private_code_llm_disclosure: prDetail.is_private
          ? allowPrivateDisclosure
          : false,
        draft: normalizeWithAi
          ? undefined
          : {
              title: prDetail.title,
              experience_type: "implementation",
              description:
                prDetail.body?.trim() ||
                `Captured from PR #${prDetail.number} (${prDetail.head_ref} -> ${prDetail.base_ref}).`,
              problem_context: null,
              implementation_details: null,
              technologies: [],
              resolution: null,
              confidence: "medium",
            },
      });
      onCreated(candidate);
      onClose();
    } catch (error) {
      if (
        error instanceof ApiClientError &&
        error.details &&
        typeof error.details === "object" &&
        "candidate_id" in error.details &&
        typeof (error.details as { candidate_id?: unknown }).candidate_id ===
          "string"
      ) {
        const cid = (error.details as { candidate_id: string }).candidate_id;
        setPreservedFailedCandidateId(cid);
        onFailedPreserved(cid);
      }
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to create knowledge draft from pull request.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pr-draft-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-zinc-800 bg-[#10131a] p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div>
            <h2
              id="pr-draft-modal-title"
              className="text-base font-semibold text-zinc-100"
            >
              Create Knowledge Draft from PR #{prDetail.number}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Turns this inspected PR into an unapproved{" "}
              <strong>AI-generated draft</strong> in Knowledge Inbox. Approved
              memories stay <strong>Unverified</strong> regardless of PR merge
              status.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Close draft dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="rounded-lg border border-zinc-800 bg-[#090b0f] p-3 text-xs space-y-1">
            <p className="font-medium text-zinc-200">{prDetail.title}</p>
            <p className="font-mono text-[11px] text-zinc-400">
              {prDetail.full_name} · {prDetail.head_ref} → {prDetail.base_ref}
            </p>
            <p className="text-[11px] text-zinc-500">
              Stage: Inspected PR → Pending Knowledge Draft (requires explicit
              approval before entering Engineering Memories).
            </p>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              {preservedFailedCandidateId ? (
                <div>
                  <Link
                    to={`/inbox/${encodeURIComponent(preservedFailedCandidateId)}`}
                    onClick={onClose}
                    className="inline-flex items-center rounded-md border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 font-medium text-rose-100 hover:bg-rose-500/30"
                  >
                    Open Preserved Failed Candidate →
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-2.5 rounded-lg border border-zinc-800/80 bg-[#090b0f] p-3.5 text-xs">
            <label className="flex items-start gap-2.5 text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={normalizeWithAi}
                onChange={(e) => setNormalizeWithAi(e.target.checked)}
                className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
              />
              <span>
                <span className="inline-flex items-center gap-1 font-medium text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Normalize PR context with AI
                </span>
                <span className="block mt-0.5 text-[11px] text-zinc-400">
                  Extracts summary, context, implementation notes, and tags into
                  a pending review draft.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeDiffs}
                onChange={(e) => setIncludeDiffs(e.target.checked)}
                className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
              />
              <span>
                <span className="font-medium">
                  Include redacted changed-file diff patches
                </span>
                <span className="block mt-0.5 text-[11px] text-zinc-400">
                  Secret files, lockfiles, and inline credentials are redacted
                  automatically.
                </span>
              </span>
            </label>

            {prDetail.is_private && normalizeWithAi && includeDiffs ? (
              <label className="flex items-start gap-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-amber-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowPrivateDisclosure}
                  onChange={(e) => setAllowPrivateDisclosure(e.target.checked)}
                  className="mt-0.5 rounded border-amber-400/50 bg-zinc-900 text-amber-500 focus:ring-amber-500"
                />
                <span>
                  <span className="font-semibold">
                    Private repository disclosure consent
                  </span>
                  <span className="block mt-0.5 text-[11px] text-amber-200/90">
                    Allow sending sanitized diffs from this private repository to
                    the backend LLM normalizer (or uncheck diff patches above).
                  </span>
                </span>
              </label>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800/80 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              {isSubmitting ? "Creating Draft..." : "Create Knowledge Draft"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
