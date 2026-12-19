import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Sparkles, X } from "lucide-react";
import { Link } from "react-router-dom";
import { ApiClientError, createIngestionCandidate } from "../../services/api";
import type {
  ExperienceType,
  IngestionCandidate,
  Project,
} from "../../types/api";
import { EXPERIENCE_TYPE_OPTIONS } from "../ui/ExperienceBadges";

interface CaptureKnowledgeModalProps {
  isOpen: boolean;
  projects: Project[];
  defaultProjectId?: string;
  onClose: () => void;
  onCreated: (candidate: IngestionCandidate) => void;
  onFailedPreserved?: (candidateId: string, projectId: string) => void;
}

export function CaptureKnowledgeModal({
  isOpen,
  projects,
  defaultProjectId = "",
  onClose,
  onCreated,
  onFailedPreserved,
}: CaptureKnowledgeModalProps) {
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [title, setTitle] = useState("");
  const [problemDescription, setProblemDescription] = useState("");
  const [technicalContext, setTechnicalContext] = useState("");
  const [proposedResolution, setProposedResolution] = useState("");
  const [normalizeWithAi, setNormalizeWithAi] = useState(true);
  const [manualExperienceType, setManualExperienceType] =
    useState<ExperienceType>("solution");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preservedFailedCandidateId, setPreservedFailedCandidateId] = useState<
    string | null
  >(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setProjectId(defaultProjectId || projects[0]?.id || "");
    setTitle("");
    setProblemDescription("");
    setTechnicalContext("");
    setProposedResolution("");
    setNormalizeWithAi(true);
    setManualExperienceType("solution");
    setErrorMessage(null);
    setPreservedFailedCandidateId(null);
  }, [isOpen, defaultProjectId, projects]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    if (!projectId) {
      setErrorMessage("Please select a project.");
      return;
    }
    const cleanedProblem = problemDescription.trim();
    if (!cleanedProblem) {
      setErrorMessage("Problem description or incident notes are required.");
      return;
    }
    if (!normalizeWithAi && (!title.trim() || cleanedProblem.length < 10)) {
      setErrorMessage(
        "When AI normalization is off, enter a title (>= 3 chars) and description (>= 10 chars).",
      );
      return;
    }

    const sections: string[] = [cleanedProblem];
    if (technicalContext.trim()) {
      sections.push(`Technical Context:\n${technicalContext.trim()}`);
    }
    if (proposedResolution.trim()) {
      sections.push(`Proposed Solution / Resolution:\n${proposedResolution.trim()}`);
    }
    const combinedNotes = sections.join("\n\n");

    setIsSubmitting(true);
    setErrorMessage(null);
    setPreservedFailedCandidateId(null);

    try {
      const candidate = await createIngestionCandidate(projectId, {
        source_type: "manual_notes",
        raw_content: combinedNotes,
        title: title.trim() || undefined,
        normalize_with_ai: normalizeWithAi,
        draft: normalizeWithAi
          ? undefined
          : {
              title: title.trim(),
              experience_type: manualExperienceType,
              description: cleanedProblem,
              problem_context: technicalContext.trim() || null,
              implementation_details: null,
              technologies: [],
              resolution: proposedResolution.trim() || null,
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
        onFailedPreserved?.(cid, projectId);
      }
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to capture engineering knowledge candidate.",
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
      aria-labelledby="capture-knowledge-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-800 bg-[#10131a] p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div>
            <h2
              id="capture-knowledge-title"
              className="text-base font-semibold text-zinc-100"
            >
              Capture Engineering Knowledge
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Submit incident notes or technical lessons into the review inbox.
              Nothing is added to permanent memory until you approve it.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Close capture modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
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
                <div className="pt-1">
                  <Link
                    to={`/inbox/${encodeURIComponent(preservedFailedCandidateId)}`}
                    onClick={onClose}
                    className="inline-flex items-center rounded-md border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 font-medium text-rose-100 hover:bg-rose-500/30"
                  >
                    Open Preserved Failed Candidate to Recover Draft →
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="capture-project"
                className="block text-xs font-medium text-zinc-300"
              >
                Project *
              </label>
              <select
                id="capture-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                required
                className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="capture-title"
                className="block text-xs font-medium text-zinc-300"
              >
                Title {normalizeWithAi ? "(optional — AI can generate)" : "*"}
              </label>
              <input
                id="capture-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required={!normalizeWithAi}
                placeholder="e.g. Redis NX lock prevents refresh race"
                className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="capture-problem"
              className="block text-xs font-medium text-zinc-300"
            >
              Problem Description or Incident Notes *
            </label>
            <textarea
              id="capture-problem"
              rows={4}
              value={problemDescription}
              onChange={(e) => setProblemDescription(e.target.value)}
              required
              placeholder="Describe what happened, root cause, symptoms, or engineering lesson..."
              className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="capture-context"
                className="block text-xs font-medium text-zinc-300"
              >
                Technical Context (optional)
              </label>
              <textarea
                id="capture-context"
                rows={3}
                value={technicalContext}
                onChange={(e) => setTechnicalContext(e.target.value)}
                placeholder="Affected services, stack, or trigger conditions..."
                className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="capture-resolution"
                className="block text-xs font-medium text-zinc-300"
              >
                Proposed Solution or Resolution (optional)
              </label>
              <textarea
                id="capture-resolution"
                rows={3}
                value={proposedResolution}
                onChange={(e) => setProposedResolution(e.target.value)}
                placeholder="Fix applied, workaround, or trade-off decided..."
                className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800/80 bg-[#090b0f] p-3.5 space-y-3">
            <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={normalizeWithAi}
                onChange={(e) => setNormalizeWithAi(e.target.checked)}
                className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
              />
              <span>
                <span className="inline-flex items-center gap-1 font-medium text-indigo-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  Request AI Normalization
                </span>
                <span className="block mt-0.5 text-[11px] text-zinc-400">
                  Extracts structured fields into Pending Review. Secrets are scrubbed
                  before AI processing; approved memories always start Unverified.
                </span>
              </span>
            </label>

            {!normalizeWithAi ? (
              <div>
                <label
                  htmlFor="capture-manual-type"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Experience Type *
                </label>
                <select
                  id="capture-manual-type"
                  value={manualExperienceType}
                  onChange={(e) =>
                    setManualExperienceType(e.target.value as ExperienceType)
                  }
                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#10131a] px-3 py-2 text-xs text-zinc-100 focus:border-indigo-500 focus:outline-none sm:max-w-xs"
                >
                  {EXPERIENCE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800/80 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || projects.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              {isSubmitting
                ? normalizeWithAi
                  ? "Normalizing & Saving..."
                  : "Saving Draft..."
                : normalizeWithAi
                  ? "Submit & Normalize"
                  : "Save Manual Draft"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
