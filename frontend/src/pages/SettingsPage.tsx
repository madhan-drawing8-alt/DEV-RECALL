import { Settings } from "lucide-react";
import { PageHeader } from "../components/ui/PageHeader";
import { PlaceholderPanel } from "../components/ui/PlaceholderPanel";
import { StatusBadge } from "../components/ui/StatusBadge";
import { API_BASE_URL } from "../services/api";

const RUNTIME_CONFIG = [
  { label: "Interface Theme", value: "Dark (Default)" },
  { label: "Backend API Base URL", value: API_BASE_URL },
  { label: "Authentication", value: "Disabled (Phase 1)" },
  { label: "Hindsight Integration", value: "Not Configured" },
  { label: "LLM Provider", value: "Not Configured" },
  { label: "GitHub Integration", value: "Not Configured" },
];

export function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Runtime configuration summary and future integration settings."
        badge={<StatusBadge variant="neutral">Read-Only in Phase 1</StatusBadge>}
      />

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
        <h2 className="text-sm font-semibold text-zinc-100">
          Client Runtime Configuration
        </h2>
        <p className="mt-1 text-xs text-zinc-400">
          Public frontend environment configuration. Secrets and API keys are
          never stored or exposed in browser code.
        </p>

        <dl className="mt-4 divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/70 bg-zinc-950/60">
          {RUNTIME_CONFIG.map((row) => (
            <div
              key={row.label}
              className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <dt className="text-xs font-medium text-zinc-400">{row.label}</dt>
              <dd className="break-all font-mono text-xs text-zinc-200">{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <PlaceholderPanel
        icon={Settings}
        title="Workspace & Integration Controls Pending"
        phaseLabel="Not Yet Implemented"
        description="Configuration forms for authentication, Hindsight endpoints, LLM providers, and GitHub webhooks will be enabled in subsequent phases."
        plannedCapabilities={[
          "Team authentication and user profile settings",
          "Hindsight service endpoint and memory bank defaults",
          "GitHub App / repository webhook configuration",
          "Database retention and export controls",
        ]}
      />
    </div>
  );
}
