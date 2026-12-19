import { useEffect, useState } from "react";
import {
  Bot,
  BrainCircuit,
  Clock,
  FileCode2,
  FolderGit2,
  GitPullRequest,
  Inbox,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { UserAvatar } from "../ui/UserAvatar";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";
import type { ConnectionState } from "../../hooks/useBackendHealth";
import {
  formatRelativeTimestamp,
  type RecentHistoryItem,
  useRecentHistory,
} from "../../utils/recentHistory";

interface SidebarProps {
  connectionState: ConnectionState;
  isOpen: boolean;
  onClose: () => void;
}

interface SidebarNavItem {
  id: string;
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  match: (pathname: string, search: string) => boolean;
}

interface SidebarGroup {
  label: string;
  items: SidebarNavItem[];
}

const NAV_GROUPS: SidebarGroup[] = [
  {
    label: "Workspace",
    items: [
      {
        id: "dashboard",
        to: "/",
        label: "Dashboard",
        icon: LayoutDashboard,
        match: (pathname) => pathname === "/",
      },
      {
        id: "projects",
        to: "/projects",
        label: "Projects",
        icon: FolderGit2,
        match: (pathname, search) => {
          const intent = new URLSearchParams(search).get("intent");
          if (
            pathname === "/projects" &&
            (intent === "explorer" || intent === "pull-requests")
          ) {
            return false;
          }
          return (
            pathname === "/projects" ||
            (/^\/projects\/[^/]+$/.test(pathname))
          );
        },
      },
      {
        id: "memories",
        to: "/memories",
        label: "Engineering Memories",
        icon: BrainCircuit,
        match: (pathname) => pathname.startsWith("/memories"),
      },
      {
        id: "inbox",
        to: "/inbox",
        label: "Knowledge Inbox",
        icon: Inbox,
        match: (pathname) => pathname.startsWith("/inbox"),
      },
    ],
  },
  {
    label: "Intelligence",
    items: [
      {
        id: "search",
        to: "/search",
        label: "Search Memory & Code",
        icon: Search,
        match: (pathname) => pathname.startsWith("/search"),
      },
      {
        id: "agent",
        to: "/agent",
        label: "AI Agent",
        icon: Bot,
        match: (pathname) => pathname.startsWith("/agent"),
      },
      {
        id: "explorer",
        to: "/projects?intent=explorer",
        label: "Repository Explorer",
        icon: FileCode2,
        match: (pathname, search) =>
          (pathname === "/projects" &&
            new URLSearchParams(search).get("intent") === "explorer") ||
          /^\/projects\/[^/]+\/repository/.test(pathname),
      },
      {
        id: "pull-requests",
        to: "/projects?intent=pull-requests",
        label: "Pull Requests",
        icon: GitPullRequest,
        match: (pathname, search) =>
          (pathname === "/projects" &&
            new URLSearchParams(search).get("intent") === "pull-requests") ||
          /^\/projects\/[^/]+\/pull-requests/.test(pathname),
      },
    ],
  },
  {
    label: "Preferences",
    items: [
      {
        id: "profile",
        to: "/profile",
        label: "Developer Profile",
        icon: UserIcon,
        match: (pathname) => pathname.startsWith("/profile"),
      },
      {
        id: "settings",
        to: "/settings",
        label: "Settings",
        icon: Settings,
        match: (pathname) => pathname.startsWith("/settings"),
      },
    ],
  },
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

function RecentSidebarIcon({ type }: { type: RecentHistoryItem["type"] }) {
  switch (type) {
    case "file":
      return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />;
    case "memory":
      return <BrainCircuit className="h-3.5 w-3.5 shrink-0 text-indigo-400" />;
    case "project":
      return <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />;
    case "pull_request":
      return <GitPullRequest className="h-3.5 w-3.5 shrink-0 text-purple-400" />;
    case "agent_run":
      return <Bot className="h-3.5 w-3.5 shrink-0 text-amber-400" />;
  }
}

export function Sidebar({ connectionState, isOpen, onClose }: SidebarProps) {
  const status = STATUS_META[connectionState];
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { recentItems, clearItems } = useRecentHistory();
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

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
    setIsLoggingOut(true);
    try {
      await logout();
      setLogoutConfirmOpen(false);
      onClose();
      showToast("Signed out of your workspace session.", "success");
      navigate("/login", { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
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
        <div className="flex items-start justify-between border-b border-zinc-800/80 px-5 py-4">
          <div className="space-y-1.5">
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
            <p className="text-[11px] leading-relaxed text-zinc-400">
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

        <div className="flex-1 overflow-y-auto px-3 py-3.5">
          <nav className="space-y-4" aria-label="Primary">
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="space-y-1">
                <p className="px-3 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                  {group.label}
                </p>
                {group.items.map(({ id, to, label, icon: Icon, match }) => {
                  const isActive = match(location.pathname, location.search);
                  return (
                    <Link
                      key={id}
                      to={to}
                      onClick={onClose}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                        isActive
                          ? "border border-zinc-800 bg-zinc-800/70 text-zinc-100"
                          : "border border-transparent text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-200"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{label}</span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Scoped Recently Viewed */}
          <section
            aria-label="Recently Viewed"
            className="mt-5 border-t border-zinc-800/80 pt-3.5"
          >
            <div className="mb-1.5 flex items-center justify-between px-3">
              <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                <Clock className="h-3 w-3" />
                Recently Viewed
              </span>
              {recentItems.length > 0 ? (
                <button
                  type="button"
                  onClick={clearItems}
                  className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                  aria-label="Clear recent history"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                  Clear
                </button>
              ) : null}
            </div>

            {recentItems.length === 0 ? (
              <p className="px-3 text-[11px] leading-relaxed text-zinc-500">
                Opened memories, files, projects, and PRs appear here for quick
                revisit.
              </p>
            ) : (
              <ul className="space-y-1">
                {recentItems.slice(0, 5).map((item) => (
                  <li key={item.id}>
                    <Link
                      to={item.href}
                      onClick={onClose}
                      className="group flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-900/70 hover:text-zinc-100"
                      title={item.breadcrumb || item.title}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <RecentSidebarIcon type={item.type} />
                        <span className="truncate">{item.title}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-zinc-500 group-hover:text-zinc-400">
                        {formatRelativeTimestamp(item.viewedAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="space-y-2.5 border-t border-zinc-800/80 px-4 py-3">
          {user ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3 py-2">
              <Link
                to="/profile"
                onClick={onClose}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
                title="Open Developer Profile"
              >
                <UserAvatar
                  fullName={user.full_name}
                  username={user.username}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-zinc-200 hover:text-white">
                    {user.full_name || user.username}
                  </p>
                  <p className="truncate font-mono text-[11px] text-zinc-500">
                    @{user.username}
                  </p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => setLogoutConfirmOpen(true)}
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
            <span className="font-mono text-[10px] text-zinc-500">Read-Only Code</span>
          </div>
        </div>
      </aside>

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Sign Out of DEVRECALL"
        description="Signing out revokes your active browser session token. You will need to sign back in to access your workspace."
        confirmLabel="Sign Out"
        submittingLabel="Signing out..."
        isSubmitting={isLoggingOut}
        onConfirm={() => void handleLogout()}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </>
  );
}
