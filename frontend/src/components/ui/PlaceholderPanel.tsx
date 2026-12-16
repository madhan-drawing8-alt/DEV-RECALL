import type { LucideIcon } from "lucide-react";
import { StatusBadge } from "./StatusBadge";

interface PlaceholderPanelProps {
  icon: LucideIcon;
  title: string;
  phaseLabel: string;
  description: string;
  plannedCapabilities: string[];
}

export function PlaceholderPanel({
  icon: Icon,
  title,
  phaseLabel,
  description,
  plannedCapabilities,
}: PlaceholderPanelProps) {
  return (
    <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-indigo-400">
            <Icon className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-medium text-zinc-100">{title}</h2>
            <p className="max-w-2xl text-sm text-zinc-400">{description}</p>
          </div>
        </div>
        <div className="shrink-0 self-start">
          <StatusBadge variant="neutral">{phaseLabel}</StatusBadge>
        </div>
      </div>

      <div className="mt-6 border-t border-zinc-800/80 pt-5">
        <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
          Scope Not Yet Implemented
        </p>
        <ul className="mt-3 grid gap-2.5 sm:grid-cols-2">
          {plannedCapabilities.map((item) => (
            <li
              key={item}
              className="flex items-center gap-2.5 rounded-lg border border-zinc-800/60 bg-zinc-950/50 px-3.5 py-2.5 text-sm text-zinc-300"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-600" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
