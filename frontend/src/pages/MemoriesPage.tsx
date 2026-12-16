import { BrainCircuit } from "lucide-react";
import { PageHeader } from "../components/ui/PageHeader";
import { PlaceholderPanel } from "../components/ui/PlaceholderPanel";
import { StatusBadge } from "../components/ui/StatusBadge";

const MEMORY_TAXONOMY = [
  {
    type: "implementation",
    detail: "Architectural patterns, module choices, and integration setups",
  },
  {
    type: "bug",
    detail: "Root causes, reproduction notes, and edge-case behaviors",
  },
  {
    type: "decision",
    detail: "Trade-offs, ADRs, and rationale behind technical choices",
  },
  {
    type: "limitation",
    detail: "Known constraints, performance ceilings, and API caveats",
  },
  {
    type: "solution",
    detail: "Verified fixes and repeatable operational workarounds",
  },
];

export function MemoriesPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Engineering Memories"
        description="Persistent record of implementations, bugs, technical decisions, limitations, and verified solutions."
        badge={<StatusBadge variant="neutral">Placeholder View</StatusBadge>}
      />

      <PlaceholderPanel
        icon={BrainCircuit}
        title="Memory Capture & Review Pending Phase 2"
        phaseLabel="Not Yet Implemented"
        description="The engineering_experiences table is provisioned in SQLite with provenance and Hindsight sync fields. Authoring, verification workflows, and automated memory extraction are not yet active."
        plannedCapabilities={[
          "Record and categorize engineering experiences",
          "Track verification status (unverified, verified, deprecated)",
          "Link memories to source commits, PRs, and issues",
          "Synchronize structured records with Hindsight",
        ]}
      />

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
        <h2 className="text-sm font-semibold text-zinc-100">
          Supported Schema Categories
        </h2>
        <p className="mt-1 text-xs text-zinc-400">
          Defined in the backend{" "}
          <code className="font-mono text-zinc-300">engineering_experiences</code>{" "}
          schema for future capture workflows.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MEMORY_TAXONOMY.map((item) => (
            <div
              key={item.type}
              className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 p-4"
            >
              <p className="font-mono text-xs font-semibold text-indigo-300">
                {item.type}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                {item.detail}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
