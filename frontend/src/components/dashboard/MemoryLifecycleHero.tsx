import { ArrowDown, ArrowRight, BrainCircuit, CheckCircle2, Database, Search } from "lucide-react";

const LIFECYCLE_STEPS = [
  {
    step: "01",
    title: "Remember",
    description: "Capture engineering experiences.",
    icon: Database,
    badgeClass: "border-indigo-500/30 bg-indigo-500/10 text-indigo-300",
  },
  {
    step: "02",
    title: "Recall",
    description: "Find relevant memories and code.",
    icon: Search,
    badgeClass: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  },
  {
    step: "03",
    title: "Learn",
    description: "Record whether recommendations worked.",
    icon: BrainCircuit,
    badgeClass: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  {
    step: "04",
    title: "Reuse",
    description: "Apply proven engineering knowledge.",
    icon: CheckCircle2,
    badgeClass: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
] as const;

export function MemoryLifecycleHero() {
  return (
    <section
      aria-label="Engineering Memory Lifecycle"
      className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-5 sm:p-6"
    >
      <div className="space-y-2">
        <p className="text-xs font-medium tracking-wide text-indigo-300 uppercase">
          Your team&apos;s experience. Every developer&apos;s advantage.
        </p>
        <h2 className="text-xl font-semibold tracking-tight text-zinc-100 sm:text-2xl">
          Your Engineering Memory, At a Glance.
        </h2>
        <p className="max-w-3xl text-sm leading-relaxed text-zinc-400">
          DEVRECALL captures engineering experience, retrieves relevant knowledge,
          learns from outcomes, and helps developers reuse proven solutions.
        </p>
      </div>

      <div className="mt-5 rounded-lg border border-zinc-800/80 bg-[#0c0f14] p-3 sm:p-3.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-stretch lg:gap-1.5">
          {LIFECYCLE_STEPS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex min-w-0 flex-1 flex-col gap-2 lg:flex-row lg:items-center lg:gap-1.5"
              >
                <div className="flex flex-1 items-start gap-3 rounded-md border border-zinc-800/70 bg-zinc-900/50 px-3 py-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${item.badgeClass}`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[11px] text-zinc-500">
                        {item.step}
                      </span>
                      <span className="text-sm font-semibold text-zinc-100">
                        {item.title}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-snug text-zinc-400">
                      {item.description}
                    </p>
                  </div>
                </div>

                {idx < LIFECYCLE_STEPS.length - 1 ? (
                  <div className="flex items-center justify-center text-zinc-600">
                    <ArrowRight
                      className="hidden h-4 w-4 shrink-0 lg:block"
                      aria-hidden="true"
                    />
                    <ArrowDown
                      className="h-3.5 w-3.5 shrink-0 lg:hidden"
                      aria-hidden="true"
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
