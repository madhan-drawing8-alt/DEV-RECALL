import type { Experience, RecordedOutcomeStatus } from "../types/api";

export type BadgeVariant = "neutral" | "success" | "warning" | "error" | "info";

export interface HumanStatusMeta {
  label: string;
  variant: BadgeVariant;
  description: string;
}

function formatUnknownStatusLabel(raw: string): string {
  const cleaned = raw.trim().replace(/[_-]+/g, " ");
  if (!cleaned) {
    return "Unknown";
  }
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Translate raw backend repository indexing statuses into human-friendly labels
 * while gracefully handling unknown or future server values.
 */
export function getRepositoryIndexStatusMeta(
  status: string | null | undefined,
): HumanStatusMeta {
  const normalized = (status ?? "").trim().toLowerCase();

  switch (normalized) {
    case "indexed":
      return {
        label: "Indexed",
        variant: "success",
        description: "Repository files and functions are searchable.",
      };
    case "indexing":
      return {
        label: "Indexing…",
        variant: "info",
        description: "Scanning repository files into the searchable code index.",
      };
    case "pending":
    case "queued":
      return {
        label: "Waiting to Index",
        variant: "neutral",
        description: "Queued for initial repository code indexing.",
      };
    case "never_indexed":
    case "":
      return {
        label: "Not Indexed Yet",
        variant: "neutral",
        description:
          "Run Index Code to make repository files and functions searchable.",
      };
    case "partial":
    case "partial_error":
      return {
        label: "Partially Indexed",
        variant: "warning",
        description:
          "Some files were indexed, while other files were skipped or failed.",
      };
    case "failed":
    case "error":
      return {
        label: "Indexing Failed",
        variant: "error",
        description:
          "Code indexing encountered an error. Review the details and retry.",
      };
    default:
      return {
        label: formatUnknownStatusLabel(normalized),
        variant: "neutral",
        description: `Repository index status: ${normalized}.`,
      };
  }
}

/**
 * Translate backend Hindsight memory synchronization statuses into clear UI
 * badges with helpful hover details and safe fallback for unknown states.
 */
export function getMemorySyncStatusMeta(
  status: string | null | undefined,
): HumanStatusMeta {
  const normalized = (status ?? "").trim().toLowerCase();

  switch (normalized) {
    case "synced":
      return {
        label: "Memory Synced",
        variant: "success",
        description: "Synced with Hindsight persistent engineering memory.",
      };
    case "pending":
    case "queued":
    case "":
      return {
        label: "Sync Pending",
        variant: "neutral",
        description:
          "Saved locally; waiting to sync with Hindsight persistent memory.",
      };
    case "failed":
    case "error":
      return {
        label: "Sync Failed",
        variant: "error",
        description:
          "Saved locally, but Hindsight memory sync failed. Retry sync when ready.",
      };
    default:
      return {
        label: formatUnknownStatusLabel(normalized),
        variant: "neutral",
        description: `Memory synchronization status: ${normalized}.`,
      };
  }
}

/**
 * Translate backend verification statuses while preserving strict semantics:
 * only Successfully Tested marks an experience as Verified.
 */
export function getVerificationStatusMeta(
  status: string | null | undefined,
): HumanStatusMeta {
  const normalized = (status ?? "").trim().toLowerCase();

  switch (normalized) {
    case "verified":
      return {
        label: "Verified",
        variant: "success",
        description: "Successfully tested and confirmed in practice.",
      };
    case "unverified":
    case "":
      return {
        label: "Unverified",
        variant: "neutral",
        description: "Not confirmed through successful testing.",
      };
    case "deprecated":
      return {
        label: "Deprecated",
        variant: "warning",
        description: "Marked deprecated; superseded or no longer recommended.",
      };
    default:
      return {
        label: formatUnknownStatusLabel(normalized),
        variant: "neutral",
        description: `Verification status: ${normalized}.`,
      };
  }
}

const OUTCOME_MARKER_RE =
  /(?:Developer Outcome|Agent Outcome)\s*\(\s*(successfully_tested|accepted|modified|rejected)\s*\)/gi;
const DESCRIPTION_OUTCOME_RE =
  /Developer recorded outcome:\s*(successfully_tested|accepted|modified|rejected)/gi;

/**
 * Extract the latest authentic developer outcome recorded on an experience
 * without inventing an outcome when none exists.
 */
export function extractRecordedOutcome(
  exp: Pick<Experience, "resolution" | "description">,
): RecordedOutcomeStatus | null {
  let latest: RecordedOutcomeStatus | null = null;

  if (exp.resolution) {
    OUTCOME_MARKER_RE.lastIndex = 0;
    let match: RegExpExecArray | null = null;
    while ((match = OUTCOME_MARKER_RE.exec(exp.resolution)) !== null) {
      latest = match[1].toLowerCase() as RecordedOutcomeStatus;
    }
    if (latest) {
      return latest;
    }
  }

  if (exp.description) {
    DESCRIPTION_OUTCOME_RE.lastIndex = 0;
    let match: RegExpExecArray | null = null;
    while ((match = DESCRIPTION_OUTCOME_RE.exec(exp.description)) !== null) {
      latest = match[1].toLowerCase() as RecordedOutcomeStatus;
    }
  }

  return latest;
}

/**
 * Present developer outcome statuses distinctly, ensuring Rejected is never
 * equated with untested Unverified experiences.
 */
export function getRecordedOutcomeMeta(
  outcome: RecordedOutcomeStatus,
): HumanStatusMeta {
  switch (outcome) {
    case "successfully_tested":
      return {
        label: "Outcome: Successfully Tested",
        variant: "success",
        description:
          "Confirmed via successful testing (marks experience as Verified).",
      };
    case "accepted":
      return {
        label: "Outcome: Accepted",
        variant: "info",
        description:
          "Accepted by a developer, not yet confirmed through successful testing.",
      };
    case "modified":
      return {
        label: "Outcome: Modified",
        variant: "warning",
        description:
          "Adapted by a developer, not yet confirmed through successful testing.",
      };
    case "rejected":
      return {
        label: "Outcome: Rejected",
        variant: "error",
        description:
          "Explicitly rejected by a developer — distinct from untested Unverified items.",
      };
  }
}

export function getCandidateStatusMeta(
  status: string | null | undefined,
): HumanStatusMeta {
  const normalized = (status ?? "").trim().toLowerCase();
  switch (normalized) {
    case "pending_review":
      return {
        label: "Pending Review",
        variant: "warning",
        description:
          "Draft extracted and awaiting developer review before becoming a permanent memory.",
      };
    case "approved":
      return {
        label: "Approved",
        variant: "success",
        description:
          "Promoted to an engineering memory (starts Unverified unless tested).",
      };
    case "rejected":
      return {
        label: "Rejected",
        variant: "error",
        description:
          "Explicitly rejected during review — not promoted to permanent memory.",
      };
    case "failed":
      return {
        label: "Normalization Failed",
        variant: "error",
        description:
          "Submitted source was preserved, but AI normalization failed. Edit draft manually to recover.",
      };
    default:
      return {
        label: formatUnknownStatusLabel(normalized),
        variant: "neutral",
        description: `Candidate status: ${normalized}.`,
      };
  }
}

export function getCandidateSourceLabel(
  sourceType: string | null | undefined,
): string {
  switch ((sourceType ?? "").trim().toLowerCase()) {
    case "manual_notes":
      return "Manual Notes";
    case "github_pr":
      return "GitHub PR";
    case "agent_capture":
      return "AI Agent Capture";
    case "document_upload":
      return "Uploaded Document";
    default:
      return formatUnknownStatusLabel(sourceType ?? "unknown");
  }
}
