import { Search } from "lucide-react";
import { PageHeader } from "../components/ui/PageHeader";
import { PlaceholderPanel } from "../components/ui/PlaceholderPanel";
import { StatusBadge } from "../components/ui/StatusBadge";

export function SearchPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Search"
        description="Recall past technical decisions, bug root causes, and verified solutions across projects."
        badge={<StatusBadge variant="neutral">Placeholder View</StatusBadge>}
      />

      <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5">
        <label htmlFor="memory-search-placeholder" className="sr-only">
          Search engineering memories (disabled in Phase 1)
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              id="memory-search-placeholder"
              type="text"
              disabled
              placeholder="Search is disabled in Phase 1 — Hindsight & indexing not yet connected"
              className="w-full cursor-not-allowed rounded-lg border border-zinc-800 bg-zinc-950/80 py-2.5 pl-10 pr-4 text-sm text-zinc-400 placeholder:text-zinc-500"
            />
          </div>
          <button
            type="button"
            disabled
            className="cursor-not-allowed rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs font-medium text-zinc-500"
          >
            Search Disabled
          </button>
        </div>
      </section>

      <PlaceholderPanel
        icon={Search}
        title="Retrieval & Semantic Recall Pending"
        phaseLabel="Not Yet Implemented"
        description="No search index, LLM synthesis, or Hindsight query pipeline is connected in Phase 1. Queries are disabled so no simulated or fake results are shown."
        plannedCapabilities={[
          "Full-text and metadata filtering across SQLite records",
          "Semantic recall powered by Hindsight memory retrieval",
          "Filter by project, category, tags, and verification status",
          "Trace answers back to original engineering experiences",
        ]}
      />
    </div>
  );
}
