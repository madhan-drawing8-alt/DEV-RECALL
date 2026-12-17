import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import type {
  Experience,
  ExperiencePayload,
  ExperienceType,
  Project,
  VerificationStatus,
} from "../../types/api";
import {
  EXPERIENCE_TYPE_OPTIONS,
  VERIFICATION_STATUS_OPTIONS,
} from "../ui/ExperienceBadges";
import { TagInput } from "../ui/TagInput";

interface ExperienceFormModalProps {
  open: boolean;
  projects: Project[];
  defaultProjectId?: string;
  initialExperience?: Experience | null;
  onClose: () => void;
  onSubmit: (payload: ExperiencePayload) => Promise<void>;
}

export function ExperienceFormModal({
  open,
  projects,
  defaultProjectId,
  initialExperience,
  onClose,
  onSubmit,
}: ExperienceFormModalProps) {
  const isEditing = Boolean(initialExperience);
  const [projectId, setProjectId] = useState("");
  const [title, setTitle] = useState("");
  const [experienceType, setExperienceType] =
    useState<ExperienceType>("implementation");
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>("unverified");
  const [description, setDescription] = useState("");
  const [problemContext, setProblemContext] = useState("");
  const [implementationDetails, setImplementationDetails] = useState("");
  const [resolution, setResolution] = useState("");
  const [sourceRef, setSourceRef] = useState("");
  const [technologies, setTechnologies] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setProjectId(
      initialExperience?.project_id ??
        defaultProjectId ??
        projects[0]?.id ??
        "",
    );
    setTitle(initialExperience?.title ?? "");
    setExperienceType(initialExperience?.experience_type ?? "implementation");
    setVerificationStatus(
      initialExperience?.verification_status ?? "unverified",
    );
    setDescription(initialExperience?.description ?? "");
    setProblemContext(initialExperience?.problem_context ?? "");
    setImplementationDetails(initialExperience?.implementation_details ?? "");
    setResolution(initialExperience?.resolution ?? "");
    setSourceRef(initialExperience?.source_ref ?? "");
    setTechnologies(initialExperience?.technologies ?? []);
    setErrorMessage(null);
  }, [open, initialExperience, defaultProjectId, projects]);

  if (!open) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl?.dataset?.tagInput === "true") {
      return;
    }
    setErrorMessage(null);

    if (!projectId) {
      setErrorMessage("Please select an associated project.");
      return;
    }
    if (!title.trim()) {
      setErrorMessage("Title is required.");
      return;
    }
    if (!description.trim()) {
      setErrorMessage("Description is required.");
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        project_id: projectId,
        title: title.trim(),
        experience_type: experienceType,
        description: description.trim(),
        problem_context: problemContext.trim() || null,
        implementation_details: implementationDetails.trim() || null,
        technologies,
        verification_status: verificationStatus,
        resolution: resolution.trim() || null,
        source_ref: sourceRef.trim() || null,
      });
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to save engineering experience.",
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
      aria-labelledby="experience-form-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-800 bg-[#10131a] p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-4">
          <h2
            id="experience-form-title"
            className="text-base font-semibold text-zinc-100"
          >
            {isEditing
              ? "Edit Engineering Experience"
              : "Record Engineering Experience"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {errorMessage}
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="exp-title"
                className="block text-xs font-medium text-zinc-300"
              >
                Title <span className="text-rose-400">*</span>
              </label>
              <input
                id="exp-title"
                type="text"
                required
                maxLength={255}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Enable SQLite PRAGMA foreign_keys per connection"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="exp-project"
                className="block text-xs font-medium text-zinc-300"
              >
                Project <span className="text-rose-400">*</span>
              </label>
              <select
                id="exp-project"
                required
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
              >
                {projects.length === 0 ? (
                  <option value="">No projects available</option>
                ) : null}
                {projects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="exp-type"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Type <span className="text-rose-400">*</span>
                </label>
                <select
                  id="exp-type"
                  value={experienceType}
                  onChange={(e) =>
                    setExperienceType(e.target.value as ExperienceType)
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                >
                  {EXPERIENCE_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="exp-status"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Status
                </label>
                <select
                  id="exp-status"
                  value={verificationStatus}
                  onChange={(e) =>
                    setVerificationStatus(e.target.value as VerificationStatus)
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                >
                  {VERIFICATION_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="exp-description"
              className="block text-xs font-medium text-zinc-300"
            >
              Description <span className="text-rose-400">*</span>
            </label>
            <textarea
              id="exp-description"
              required
              rows={3}
              maxLength={10000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Concise summary of what happened, what was built, or what was decided..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="exp-context"
              className="block text-xs font-medium text-zinc-300"
            >
              Problem or Context
            </label>
            <textarea
              id="exp-context"
              rows={3}
              maxLength={10000}
              value={problemContext}
              onChange={(e) => setProblemContext(e.target.value)}
              placeholder="Constraints, symptoms, trade-offs, or reproduction details..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="exp-implementation"
              className="block text-xs font-medium text-zinc-300"
            >
              Approach or Implementation Details
            </label>
            <textarea
              id="exp-implementation"
              rows={3}
              maxLength={15000}
              value={implementationDetails}
              onChange={(e) => setImplementationDetails(e.target.value)}
              placeholder="Technical steps, architecture notes, or code approach..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="exp-resolution"
              className="block text-xs font-medium text-zinc-300"
            >
              Outcome / Verification Notes (optional)
            </label>
            <textarea
              id="exp-resolution"
              rows={2}
              maxLength={10000}
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              placeholder="How it was verified, tests run, or final outcome..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <TagInput
            id="exp-technologies"
            label="Technologies Used"
            values={technologies}
            onChange={setTechnologies}
            placeholder="e.g. SQLAlchemy, SQLite, TypeScript"
          />

          <div className="space-y-1.5">
            <label
              htmlFor="exp-source-ref"
              className="block text-xs font-medium text-zinc-300"
            >
              Source-Code Reference (optional)
            </label>
            <input
              id="exp-source-ref"
              type="text"
              maxLength={255}
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
              placeholder="e.g. backend/app/db/session.py:28 or PR #42"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-zinc-800/80 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || projects.length === 0}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting
                ? "Saving..."
                : isEditing
                  ? "Save Changes"
                  : "Record Experience"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
