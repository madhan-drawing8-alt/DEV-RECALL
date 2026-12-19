import { ApiClientError } from "../services/api";
import type { DocumentUploadType } from "../types/api";

export const DEFAULT_DOCUMENT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export const ACCEPTED_DOCUMENT_EXTENSIONS = [".md", ".txt", ".pdf"] as const;

export const DOCUMENT_FILE_INPUT_ACCEPT =
  ".md,.txt,.pdf,text/markdown,text/x-markdown,text/plain,application/pdf";

const ALLOWED_MIME_BY_EXTENSION: Record<DocumentUploadType, ReadonlySet<string>> = {
  md: new Set(["text/markdown", "text/x-markdown", "text/plain"]),
  txt: new Set(["text/plain"]),
  pdf: new Set(["application/pdf", "application/x-pdf"]),
};

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export type DocumentValidationResult =
  | { valid: true; extension: DocumentUploadType }
  | { valid: false; error: string };

export function validateDocumentFile(
  file: File,
  maxBytes: number = DEFAULT_DOCUMENT_UPLOAD_MAX_BYTES,
): DocumentValidationResult {
  const name = file.name.trim().toLowerCase();
  const dotIdx = name.lastIndexOf(".");
  const rawExt = dotIdx >= 0 ? name.slice(dotIdx + 1) : "";

  if (rawExt !== "md" && rawExt !== "txt" && rawExt !== "pdf") {
    return {
      valid: false,
      error:
        "Unsupported file format. Only Markdown (.md), plain text (.txt), and PDF (.pdf) files are allowed.",
    };
  }

  const ext = rawExt as DocumentUploadType;
  const normalizedMime = (file.type || "").split(";", 1)[0].trim().toLowerCase();
  if (normalizedMime && !ALLOWED_MIME_BY_EXTENSION[ext].has(normalizedMime)) {
    return {
      valid: false,
      error: `MIME type "${normalizedMime}" does not match .${ext} document format. Select an authentic .md, .txt, or .pdf file.`,
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: "Selected file is empty (0 bytes). Choose a file with readable text content.",
    };
  }

  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `Selected file (${formatFileSize(file.size)}) exceeds the ${formatFileSize(maxBytes)} upload limit.`,
    };
  }

  return { valid: true, extension: ext };
}

export function extractPreservedCandidateId(error: unknown): string | null {
  if (
    error instanceof ApiClientError &&
    error.details &&
    typeof error.details === "object" &&
    "candidate_id" in error.details &&
    typeof (error.details as { candidate_id?: unknown }).candidate_id === "string"
  ) {
    return (error.details as { candidate_id: string }).candidate_id;
  }
  return null;
}

export function formatDocumentUploadError(error: unknown): string {
  if (error instanceof ApiClientError) {
    switch (error.code) {
      case "unsupported_document_type":
        return "Unsupported document format. Only Markdown (.md), plain text (.txt), and PDF (.pdf) files are supported.";
      case "document_mime_mismatch":
        return "File MIME type does not match its extension. Upload an authentic .md, .txt, or .pdf file.";
      case "document_signature_mismatch":
        return "File signature does not match the selected format (.md/.txt must be plain UTF-8 text; .pdf must start with %PDF-).";
      case "document_too_large":
        return "Uploaded file exceeds the server's maximum upload size limit (10 MB). Split or shorten the document and retry.";
      case "empty_document":
        return "The uploaded document is empty or contains no readable text content.";
      case "invalid_utf8_encoding":
        return "Invalid text encoding. Markdown (.md) and plain text (.txt) files must be UTF-8 encoded.";
      case "corrupted_pdf":
        return "This PDF could not be parsed safely because it appears corrupted or malformed.";
      case "encrypted_pdf":
        return "Encrypted or password-protected PDFs cannot be extracted. Remove password protection and try again.";
      case "image_only_pdf":
        return "This PDF contains no extractable text (likely scanned or image-only), and OCR is disabled. Export selectable text/Markdown or run OCR locally first.";
      case "llm_disabled":
      case "llm_unconfigured":
      case "llm_normalization_failed":
      case "llm_timeout":
        return error.message
          ? `${error.message} Your extracted document text was preserved so you can complete the draft manually.`
          : "AI normalization is unavailable right now. Your extracted document text was preserved so you can complete the draft manually.";
      default:
        break;
    }

    if (error.status === 401) {
      return "Authentication failed or your session expired. Please sign in again and retry.";
    }
    if (error.status === 403 || error.status === 404) {
      return "You do not have permission to upload documents to the selected project.";
    }
    return error.message;
  }

  if (error instanceof TypeError) {
    return "Network error while uploading the document. Check your connection and confirm the backend server is reachable.";
  }

  return error instanceof Error
    ? error.message
    : "Failed to upload document into Knowledge Inbox.";
}
