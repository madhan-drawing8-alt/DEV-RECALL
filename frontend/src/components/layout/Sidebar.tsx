import { useEffect } from "react";
import {
  Bot,
  BrainCircuit,
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
  X,
} from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";
import type { ConnectionState } from "../../hooks/useBackendHealth";

interface SidebarProps {
  connectionState: ConnectionState;
  isOpen: boolean;
  onClose: () => void;
}

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/projects", label: "Projects", icon: FolderGit2, end: false },
  {
    to: "/memories",
    label: "Engineering Memories",
    icon: BrainCircuit,
    end: false,
  },
  { to: "/search", label: "Search", icon: Search, end: false },
  { to: "/agent", label: "AI Agent", icon: Bot, end: false },
  { to: "/settings", label: "Settings", icon: Settings, end: false },
];

export const STATUS_META: Record<
  ConnectionState,
  { dotClass: string; label: string }
> = {
  checking: { dotClass: "bg-zinc-400", label: "Checking API..." },
  connected: { dotClass: "bg-emerald-400", label: "API Connected" },
  degraded: { dotClass: "bg-amber-400", label: "API Degraded" },
  offline: { dotClass: "bg-rose-400", label: "API Offline" },
};

export function Sidebar({ connectionState, isOpen, onClose }: SidebarProps) {
  const status = STATUS_META[connectionState];
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const handleLogout = async () => {
    await logout();
    onClose();
    showToast("Signed out.", "success");
    navigate("/login", { replace: true });
  };

  return (
    <>
      {isOpen ? (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-zinc-800/80 bg-[#0c0f15] transition-transform duration-150 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "max-lg:-translate-x-full"
        }`}
      >
        <div className="flex items-start justify-between border-b border-zinc-800/80 px-5 py-5">
          <div className="space-y-2">
            <Link
              to="/"
              onClick={onClose}
              className="group flex items-center gap-2.5 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-500/40 bg-indigo-500/15 text-indigo-400 transition-colors group-hover:border-indigo-400/60">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  className="h-4 w-4"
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
                <span className="font-mono text-sm font-semibold tracking-wider text-zinc-100">
                  DEVRECALL
                </span>
                <span className="ml-2 rounded border border-zinc-700/80 bg-zinc-800/70 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                  v0.2
                </span>
              </div>
            </Link>
            <p className="text-xs leading-relaxed text-zinc-400">
              Your team&apos;s experience. Every developer&apos;s advantage.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "border border-zinc-800 bg-zinc-800/70 text-zinc-100"
                    : "border border-transparent text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-200"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="space-y-3 border-t border-zinc-800/80 px-4 py-3.5">
          {user ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-zinc-200">
                  {user.full_name || user.username}
                </p>
                <p className="truncate font-mono text-[11px] text-zinc-500">
                  @{user.username}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="shrink-0 rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}

          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2"
          >
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${status.dotClass}`} />
              <span className="text-xs font-medium text-zinc-300">
                {status.label}
              </span>
            </div>
            <span className="font-mono text-[11px] text-zinc-500">Phase 4</span>
          </div>
        </div>
      </aside>
    </>
  );
}
