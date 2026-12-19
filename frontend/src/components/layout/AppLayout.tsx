import { useEffect, useState, type ReactNode } from "react";
import { Menu, Search } from "lucide-react";
import { Link } from "react-router-dom";
import type { ConnectionState } from "../../hooks/useBackendHealth";
import { UniversalSearchModal } from "../search/UniversalSearchModal";
import { AccountMenu } from "./AccountMenu";
import { Sidebar, STATUS_META } from "./Sidebar";

interface AppLayoutProps {
  connectionState: ConnectionState;
  demoMode?: boolean;
  children: ReactNode;
}

export function AppLayout({
  connectionState,
  demoMode = false,
  children,
}: AppLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const status = STATUS_META[connectionState];

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const isMac =
    typeof navigator !== "undefined" &&
    /mac/i.test(navigator.platform || navigator.userAgent);
  const shortcutLabel = isMac ? "⌘K" : "Ctrl K";

  return (
    <div className="flex min-h-screen bg-[#090b0f] text-zinc-100">
      <Sidebar
        connectionState={connectionState}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Persistent Top Utility Bar (Mobile + Desktop Universal Search Entry) */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#0c0f15]/95 px-4 py-2.5 backdrop-blur sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5 lg:hidden">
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

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Open Universal Search"
            className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#090b0f] px-3 py-1.5 text-left text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 sm:max-w-lg"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <span className="truncate">
                Search memories, functions, files, projects, PRs...
              </span>
            </span>
            <kbd className="hidden shrink-0 rounded border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline-block">
              {shortcutLabel}
            </kbd>
          </button>

          <div className="flex shrink-0 items-center gap-2.5">
            {demoMode ? (
              <span
                title="Isolated synthetic demo workspace (backend/demo.db) — completely separate from devrecall.db"
                className="hidden sm:inline-flex items-center rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-200"
              >
                Demo Workspace
              </span>
            ) : null}
            <div className="flex items-center gap-2 lg:hidden">
              <span className={`h-2 w-2 rounded-full ${status.dotClass}`} />
              <span className="sr-only sm:not-sr-only sm:text-xs sm:text-zinc-400">
                {status.label}
              </span>
            </div>
            <AccountMenu />
          </div>
        </header>

        <main className="flex-1 px-5 py-6 sm:px-8 sm:py-8">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>

      <UniversalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  );
}
