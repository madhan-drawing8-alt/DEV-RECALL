import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileText,
  FileUp,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import { uploadDocumentIngestionCandidate } from "../../services/api";
import type { IngestionCandidate, Project } from "../../types/api";
import {
  DEFAULT_DOCUMENT_UPLOAD_MAX_BYTES,
  DOCUMENT_FILE_INPUT_ACCEPT,
  extractPreservedCandidateId,
  formatDocumentUploadError,
  formatFileSize,
  validateDocumentFile,
} from "../../utils/documentUpload";
import { getCandidateStatusMeta } from "../../utils/statusLabels";
import { StatusBadge } from "../ui/StatusBadge";

interface UploadDocumentModalProps {
  isOpen: boolean;
  projects: Project[];
  defaultProjectId?: string;
  onClose: () => void;
  onUploaded: (candidate: IngestionCandidate) => void;
  onFailedPreserved?: (candidateId: string, projectId: string) => void;
}

export function UploadDocumentModal({
  isOpen,
  projects,
  defaultProjectId = "",
  onClose,
  onUploaded,
  onFailedPreserved,
}: UploadDocumentModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [projectId, setProjectId] = useState(defaultProjectId);
  const [title, setTitle] = useState("");
  const [normalizeWithAi, setNormalizeWithAi] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedExt, setSelectedExt] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [preservedFailedCandidateId, setPreservedFailedCandidateId] = useState<
    string | null
  >(null);
  const [uploadedCandidate, setUploadedCandidate] =
    useState<IngestionCandidate | null>(null);

  const resetSelectionState = () => {
    setSelectedFile(null);
    setSelectedExt(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setProjectId(defaultProjectId || projects[0]?.id || "");
    setTitle("");
    setNormalizeWithAi(true);
    setSelectedFile(null);
    setSelectedExt(null);
    setIsDragging(false);
    setIsUploading(false);
    setErrorMessage(null);
    setPreservedFailedCandidateId(null);
    setUploadedCandidate(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [isOpen, defaultProjectId, projects]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isUploading) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isUploading, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleCandidateFile = (file: File | null | undefined) => {
    if (!file || isUploading) {
      return;
    }
    setErrorMessage(null);
    setPreservedFailedCandidateId(null);

    const validation = validateDocumentFile(file, DEFAULT_DOCUMENT_UPLOAD_MAX_BYTES);
    if (!validation.valid) {
      resetSelectionState();
      setErrorMessage(validation.error);
      return;
    }

    setSelectedFile(file);
    setSelectedExt(validation.extension);
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    handleCandidateFile(file);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isUploading && !isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (isDragging) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (isUploading) {
      return;
    }
    const file = event.dataTransfer.files?.[0];
    handleCandidateFile(file);
  };

  const handleUploadAnother = () => {
    setUploadedCandidate(null);
    setTitle("");
    setErrorMessage(null);
    setPreservedFailedCandidateId(null);
    resetSelectionState();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isUploading) {
      return;
    }
    if (!projectId) {
      setErrorMessage("Please select a project.");
      return;
    }
    if (!selectedFile) {
      setErrorMessage(
        "Please select a Markdown (.md), plain text (.txt), or PDF (.pdf) file.",
      );
      return;
    }

    const validation = validateDocumentFile(
      selectedFile,
      DEFAULT_DOCUMENT_UPLOAD_MAX_BYTES,
    );
    if (!validation.valid) {
      resetSelectionState();
      setErrorMessage(validation.error);
      return;
    }

    setIsUploading(true);
    setErrorMessage(null);
    setPreservedFailedCandidateId(null);

    try {
      const candidate = await uploadDocumentIngestionCandidate(projectId, {
        file: selectedFile,
        normalize_with_ai: normalizeWithAi,
        title: title.trim() || undefined,
      });
      setUploadedCandidate(candidate);
      onUploaded(candidate);
    } catch (error) {
      const preservedId = extractPreservedCandidateId(error);
      if (preservedId) {
        setPreservedFailedCandidateId(preservedId);
        onFailedPreserved?.(preservedId, projectId);
      }
      setErrorMessage(formatDocumentUploadError(error));
    } finally {
      setIsUploading(false);
    }
  };

  const uploadedMeta = uploadedCandidate?.document_metadata ?? null;
  const uploadedStatusMeta = uploadedCandidate
    ? getCandidateStatusMeta(uploadedCandidate.status)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-document-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-800 bg-[#10131a] p-5 sm:p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 pb-4">
          <div>
            <h2
              id="upload-document-title"
              className="flex items-center gap-2 text-base font-semibold text-zinc-100"
            >
              <FileUp className="h-4 w-4 text-indigo-400" />
              Upload Engineering Document
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Extract text from Markdown, TXT, or PDF files into the Knowledge
              Inbox for review. Nothing is saved as permanent memory until you
              approve it.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
            aria-label="Close document upload modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {uploadedCandidate ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                  <CheckCircle2 className="h-4 w-4" />
                  Document Extracted &amp; Staged in Knowledge Inbox
                </span>
                {uploadedStatusMeta ? (
                  <StatusBadge
                    variant={uploadedStatusMeta.variant}
                    title={uploadedStatusMeta.description}
                  >
                    {uploadedStatusMeta.label}
                  </StatusBadge>
                ) : null}
              </div>
              <p className="text-xs text-zinc-200">
                Candidate{" "}
                <span className="font-medium text-white">
                  {uploadedCandidate.title ||
                    uploadedMeta?.original_filename ||
                    "Untitled document"}
                </span>{" "}
                is staged as{" "}
                <span className="font-medium">
                  {uploadedStatusMeta?.label || uploadedCandidate.status}
                </span>
                . Review and approve it before adding to permanent Engineering
                Memories.
              </p>

              {uploadedMeta ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-emerald-500/20 pt-2.5 text-[11px] sm:grid-cols-3">
                  <div>
                    <dt className="text-zinc-400">File</dt>
                    <dd className="truncate font-mono text-zinc-100">
                      {uploadedMeta.original_filename}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-400">Type / Size</dt>
                    <dd className="text-zinc-100">
                      .{uploadedMeta.document_type.toUpperCase()} •{" "}
                      {formatFileSize(uploadedMeta.size_bytes)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-400">Extracted</dt>
                    <dd className="text-zinc-100">
                      {uploadedMeta.extracted_chars.toLocaleString()} chars
                      {uploadedMeta.page_count !== null
                        ? ` • ${uploadedMeta.page_count} ${
                            uploadedMeta.page_count === 1 ? "page" : "pages"
                          }`
                        : ""}
                    </dd>
                  </div>
                </dl>
              ) : null}
            </div>

            {uploadedMeta?.truncated ? (
              <div
                role="note"
                className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Extraction was truncated due to the server page or character
                  limit. Inspect the extracted text on the review page before
                  approving.
                </span>
              </div>
            ) : null}

            {uploadedCandidate.duplicate_warning?.has_duplicate ? (
              <div
                role="note"
                className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      Possible Duplicate Document (
                      {uploadedCandidate.duplicate_warning.match_reason})
                    </p>
                    <p className="mt-0.5">
                      {uploadedCandidate.duplicate_warning.message}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 pl-6">
                  {uploadedCandidate.duplicate_warning.existing_experience_id ? (
                    <Link
                      to={`/memories?experienceId=${encodeURIComponent(uploadedCandidate.duplicate_warning.existing_experience_id)}`}
                      onClick={onClose}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/30"
                    >
                      Inspect Existing Memory
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  ) : null}
                  {uploadedCandidate.duplicate_warning.existing_candidate_id ? (
                    <Link
                      to={`/inbox/${encodeURIComponent(uploadedCandidate.duplicate_warning.existing_candidate_id)}`}
                      onClick={onClose}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/20 px-2.5 py-1 font-medium text-amber-100 hover:bg-amber-500/30"
                    >
                      Inspect Matching Candidate
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800/80 pt-4">
              <button
                type="button"
                onClick={handleUploadAnother}
                className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Upload Another
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Done
              </button>
              <Link
                to={`/inbox/${encodeURIComponent(uploadedCandidate.id)}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Review Candidate Draft →
              </Link>
            </div>
          </div>
        ) : (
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
                  <div className="pt-1 pl-6">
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

            {/* Drag-and-drop / File Picker Zone */}
            <div>
              <label
                htmlFor="upload-document-file-input"
                className="block text-xs font-medium text-zinc-300"
              >
                Document File *
              </label>
              <input
                ref={fileInputRef}
                id="upload-document-file-input"
                type="file"
                accept={DOCUMENT_FILE_INPUT_ACCEPT}
                onChange={handleFileInputChange}
                disabled={isUploading}
                className="sr-only"
              />

              {!selectedFile ? (
                <div
                  onDragEnter={handleDragOver}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`mt-1.5 flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors ${
                    isDragging
                      ? "border-indigo-400 bg-indigo-500/10"
                      : "border-zinc-700/80 bg-[#090b0f] hover:border-zinc-600"
                  }`}
                >
                  <Upload className="h-7 w-7 text-indigo-400" />
                  <p className="mt-2 text-xs font-medium text-zinc-200">
                    Drag and drop a document here, or choose a file from your
                    device
                  </p>
                  <p className="mt-1 text-[11px] text-zinc-400">
                    Supported formats: <span className="font-mono">.md</span>,{" "}
                    <span className="font-mono">.txt</span>,{" "}
                    <span className="font-mono">.pdf</span> • Max size:{" "}
                    {formatFileSize(DEFAULT_DOCUMENT_UPLOAD_MAX_BYTES)}
                  </p>
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    Choose Document File
                  </button>
                </div>
              ) : (
                <div className="mt-1.5 flex flex-col gap-3 rounded-xl border border-zinc-700/80 bg-[#090b0f] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-300">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-zinc-100">
                        {selectedFile.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        {selectedExt ? `.${selectedExt.toUpperCase()} • ` : ""}
                        {formatFileSize(selectedFile.size)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                    >
                      Replace File
                    </button>
                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={() => {
                        resetSelectionState();
                        setErrorMessage(null);
                      }}
                      aria-label="Remove selected file"
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="upload-doc-project"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Project *
                </label>
                <select
                  id="upload-doc-project"
                  value={projectId}
                  onChange={(e) => setProjectId(e.target.value)}
                  required
                  disabled={isUploading}
                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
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
                  htmlFor="upload-doc-title"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Optional Title
                </label>
                <input
                  id="upload-doc-title"
                  type="text"
                  maxLength={255}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={isUploading}
                  placeholder="Defaults to filename or AI draft title"
                  className="mt-1.5 w-full rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800/80 bg-[#090b0f] p-3.5">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-zinc-200">
                <input
                  type="checkbox"
                  checked={normalizeWithAi}
                  onChange={(e) => setNormalizeWithAi(e.target.checked)}
                  disabled={isUploading}
                  className="mt-0.5 rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
                />
                <span>
                  <span className="inline-flex items-center gap-1 font-medium text-indigo-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    Request AI Normalization
                  </span>
                  <span className="mt-0.5 block text-[11px] text-zinc-400">
                    Extracts structured lesson fields into Pending Review. Secrets
                    are scrubbed before AI processing, and approved memories
                    always start Unverified.
                  </span>
                </span>
              </label>
            </div>

            {isUploading ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200"
              >
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>
                  {normalizeWithAi
                    ? "Uploading document, extracting text, and normalizing structured draft with AI..."
                    : "Uploading document and extracting sanitized text..."}
                </span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800/80 pt-4">
              <button
                type="button"
                onClick={onClose}
                disabled={isUploading}
                className="rounded-lg border border-zinc-700/80 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isUploading || !selectedFile || projects.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <FileUp className="h-3.5 w-3.5" />
                    Upload to Knowledge Inbox
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
