import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Remember",
    description: "Capture engineering experiences.",
  },
  {
    step: "02",
    title: "Recall",
    description: "Find relevant memories and code.",
  },
  {
    step: "03",
    title: "Learn",
    description: "Record whether recommendations worked.",
  },
  {
    step: "04",
    title: "Reuse",
    description: "Apply proven engineering knowledge.",
  },
] as const;

const CAPABILITIES = [
  {
    title: "Persistent Engineering Memory",
    description:
      "Store verified solutions, bugs, limitations, and architectural decisions in SQLite, synchronized with Hindsight Cloud for semantic recall across sessions.",
  },
  {
    title: "Code & Pull Request Context",
    description:
      "Connect GitHub repositories read-only to browse source trees, index code with SQLite FTS5, and review pull requests against historical team lessons.",
  },
  {
    title: "Evidence-Grounded AI Agent",
    description:
      "Evaluate new engineering problems against retrieved memories and indexed code to decide whether to REUSE, ADAPT, or CREATE — with transparent citations.",
  },
  {
    title: "Human-Reviewed Knowledge Inbox",
    description:
      "Stage raw notes, pull request drafts, and Markdown, TXT, or PDF documents for review and explicit approval before promoting them to long-term memory.",
  },
] as const;

interface AboutPageProps {
  version?: string | null;
}

export function AboutPage({ version }: AboutPageProps) {
  const displayVersion = version ? `v${version.replace(/^v/, "")}` : "v0.2";

  return (
    <div className="max-w-3xl space-y-10">
      <header className="space-y-4 border-b border-zinc-800/70 pb-8">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-indigo-500/35 bg-indigo-500/10 text-indigo-400">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-4.5 w-4.5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3v18" />
              <path d="M5 8l7-5 7 5" />
              <path d="M5 16l7 5 7-5" />
              <circle cx="12" cy="12" r="2.2" fill="currentColor" />
            </svg>
          </div>
          <div>
            <h1 className="font-mono text-lg font-semibold tracking-wider text-zinc-100">
              DEVRECALL
            </h1>
            <p className="text-xs text-zinc-500">
              Your team&apos;s experience. Every developer&apos;s advantage.
            </p>
          </div>
        </div>

        <p className="max-w-2xl text-sm leading-relaxed text-zinc-300">
          DEVRECALL is a persistent engineering memory platform that helps
          developers preserve technical experience, retrieve relevant solutions
          and code context, and make better development decisions using
          evidence-grounded AI memory.
        </p>
      </header>

      <section aria-label="How DEVRECALL works" className="space-y-4">
        <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
          Core Workflow
        </h2>
        <div className="divide-y divide-zinc-800/70 border-y border-zinc-800/70">
          {WORKFLOW_STEPS.map((item) => (
            <div
              key={item.step}
              className="flex items-baseline gap-4 py-3.5"
            >
              <span className="w-6 shrink-0 font-mono text-xs text-zinc-500">
                {item.step}
              </span>
              <span className="w-24 shrink-0 text-sm font-medium text-zinc-100">
                {item.title}
              </span>
              <span className="text-sm text-zinc-400">{item.description}</span>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="Key capabilities" className="space-y-4">
        <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
          Capabilities
        </h2>
        <div className="grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2">
          {CAPABILITIES.map((cap) => (
            <div key={cap.title} className="space-y-1.5">
              <h3 className="text-sm font-medium text-zinc-100">{cap.title}</h3>
              <p className="text-xs leading-relaxed text-zinc-400">
                {cap.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-800/70 pt-6 text-xs text-zinc-500">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono">
          <span>{displayVersion}</span>
          <span aria-hidden="true">·</span>
          <span>Read-only repository access</span>
          <span aria-hidden="true">·</span>
          <span>Private-code consent enforced</span>
        </div>
        <Link
          to="/integrations"
          className="inline-flex items-center gap-1.5 font-medium text-indigo-400 transition-colors hover:text-indigo-300"
        >
          View Integrations
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </footer>
    </div>
  );
}
