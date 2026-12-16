import { useState, type ReactNode } from "react";
import { Menu } from "lucide-react";
import { Link } from "react-router-dom";
import type { ConnectionState } from "../../hooks/useBackendHealth";
import { Sidebar, STATUS_META } from "./Sidebar";

interface AppLayoutProps {
  connectionState: ConnectionState;
  children: ReactNode;
}

export function AppLayout({ connectionState, children }: AppLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const status = STATUS_META[connectionState];

  return (
    <div className="flex min-h-screen bg-[#090b0f] text-zinc-100">
      <Sidebar
        connectionState={connectionState}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-zinc-800/80 bg-[#0c0f15] px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-md border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
              aria-label="Open navigation"
              aria-expanded={sidebarOpen}
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link
              to="/"
              className="font-mono text-sm font-semibold tracking-wider text-zinc-100"
            >
              DEVRECALL
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${status.dotClass}`} />
            <span className="text-xs text-zinc-400">{status.label}</span>
          </div>
        </header>

        <main className="flex-1 px-5 py-6 sm:px-8 sm:py-8">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
