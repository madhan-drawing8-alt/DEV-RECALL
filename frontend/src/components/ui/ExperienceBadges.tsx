import type {
  ExperienceType,
  HindsightSyncStatus,
  VerificationStatus,
} from "../../types/api";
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

const STATUS_VARIANTS: Record<
  VerificationStatus,
  "success" | "neutral" | "warning"
> = {
  verified: "success",
  unverified: "neutral",
  deprecated: "warning",
};

const STATUS_LABELS: Record<VerificationStatus, string> = {
  verified: "Verified",
  unverified: "Unverified",
  deprecated: "Deprecated",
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
  const key = status as VerificationStatus;
  return (
    <StatusBadge variant={STATUS_VARIANTS[key] ?? "neutral"}>
      {STATUS_LABELS[key] ?? status}
    </StatusBadge>
  );
}

const SYNC_VARIANTS: Record<
  HindsightSyncStatus,
  "success" | "neutral" | "error"
> = {
  synced: "success",
  pending: "neutral",
  failed: "error",
};

const SYNC_LABELS: Record<HindsightSyncStatus, string> = {
  synced: "Hindsight Synced",
  pending: "Sync Pending",
  failed: "Sync Failed",
};

export function HindsightSyncBadge({
  status,
}: {
  status: HindsightSyncStatus | string;
}) {
  const key = status as HindsightSyncStatus;
  return (
    <StatusBadge variant={SYNC_VARIANTS[key] ?? "neutral"}>
      {SYNC_LABELS[key] ?? status}
    </StatusBadge>
  );
}
