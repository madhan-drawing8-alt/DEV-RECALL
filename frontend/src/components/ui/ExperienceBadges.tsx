import type {
  ExperienceType,
  HindsightSyncStatus,
  RecordedOutcomeStatus,
  VerificationStatus,
} from "../../types/api";
import {
  getMemorySyncStatusMeta,
  getRecordedOutcomeMeta,
  getVerificationStatusMeta,
} from "../../utils/statusLabels";
import { StatusBadge } from "./StatusBadge";

export const EXPERIENCE_TYPE_OPTIONS: Array<{
  value: ExperienceType;
  label: string;
}> = [
  { value: "implementation", label: "Implementation" },
  { value: "bug", label: "Bug" },
  { value: "decision", label: "Decision" },
  { value: "limitation", label: "Limitation" },
  { value: "solution", label: "Solution" },
];

export const VERIFICATION_STATUS_OPTIONS: Array<{
  value: VerificationStatus;
  label: string;
}> = [
  { value: "unverified", label: "Unverified" },
  { value: "verified", label: "Verified" },
  { value: "deprecated", label: "Deprecated" },
];

const TYPE_VARIANTS: Record<
  ExperienceType,
  "info" | "error" | "warning" | "neutral" | "success"
> = {
  implementation: "info",
  bug: "error",
  decision: "warning",
  limitation: "neutral",
  solution: "success",
};

const TYPE_LABELS: Record<ExperienceType, string> = {
  implementation: "Implementation",
  bug: "Bug",
  decision: "Decision",
  limitation: "Limitation",
  solution: "Solution",
};

export function ExperienceTypeBadge({ type }: { type: ExperienceType }) {
  return (
    <StatusBadge variant={TYPE_VARIANTS[type] ?? "neutral"}>
      {TYPE_LABELS[type] ?? type}
    </StatusBadge>
  );
}

export function VerificationStatusBadge({
  status,
}: {
  status: string;
}) {
  const meta = getVerificationStatusMeta(status);
  return (
    <StatusBadge variant={meta.variant} title={meta.description}>
      {meta.label}
    </StatusBadge>
  );
}

export function RecordedOutcomeBadge({
  outcome,
}: {
  outcome: RecordedOutcomeStatus;
}) {
  const meta = getRecordedOutcomeMeta(outcome);
  return (
    <StatusBadge variant={meta.variant} title={meta.description}>
      {meta.label}
    </StatusBadge>
  );
}

export function HindsightSyncBadge({
  status,
}: {
  status: HindsightSyncStatus | string;
}) {
  const meta = getMemorySyncStatusMeta(status);
  return (
    <StatusBadge variant={meta.variant} title={meta.description}>
      {meta.label}
    </StatusBadge>
  );
}

/**
 * Clarifies the strict distinction between Verified, Unverified, and Rejected
 * experiences without changing backend outcome semantics.
 */
export function VerificationOutcomeLegend() {
  return (
    <div
      aria-label="Verification and outcome status guide"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-zinc-800/80 bg-[#0d1016] px-4 py-2.5 text-xs text-zinc-400"
    >
      <span className="font-medium text-zinc-300">Status Guide:</span>
      <span className="inline-flex items-center gap-1.5">
        <StatusBadge variant="success">Verified</StatusBadge>
        <span>Successfully tested</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <StatusBadge variant="neutral">Unverified</StatusBadge>
        <span>Not confirmed through successful testing</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <StatusBadge variant="error">Outcome: Rejected</StatusBadge>
        <span>Explicitly rejected by a developer (distinct from Unverified)</span>
      </span>
    </div>
  );
}
