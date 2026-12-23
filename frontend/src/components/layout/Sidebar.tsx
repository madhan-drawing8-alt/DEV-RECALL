import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  BrainCircuit,
  Clock,
  FileCode2,
  FolderGit2,
  GitPullRequest,
  Home,
  Inbox,
  Info,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import type { ConnectionState } from "../../hooks/useBackendHealth";
import {
  formatRelativeTimestamp,
  type RecentHistoryItem,
  useRecentHistory,
} from "../../utils/recentHistory";

const SIDEBAR_COLLAPSED_KEY = "devrecall_sidebar_collapsed";

interface SidebarProps {
  connectionState: ConnectionState;
  version?: string | null;
  isOpen: boolean;
  onClose: () => void;
}

interface SidebarNavItem {
  id: string;
  to: string;
  label: string;
  icon: typeof Home;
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
        id: "home",
        to: "/",
        label: "Home",
        icon: Home,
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
            /^\/projects\/[^/]+$/.test(pathname)
          );
        },
      },
      {
        id: "memories",
        to: "/memories",
        label: "Memories",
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
    label: "Development",
    items: [
      {
        id: "code-prs",
        to: "/projects?intent=explorer",
        label: "Code & Pull Requests",
        icon: FileCode2,
        match: (pathname, search) => {
          const intent = new URLSearchParams(search).get("intent");
          return (
            (pathname === "/projects" &&
              (intent === "explorer" || intent === "pull-requests")) ||
            /^\/projects\/[^/]+\/(repository|pull-requests)/.test(pathname)
          );
        },
      },
      {
        id: "agent",
        to: "/agent",
        label: "AI Agent",
        icon: Bot,
        match: (pathname) => pathname.startsWith("/agent"),
      },
    ],
  },
  {
    label: "System",
    items: [
      {
        id: "integrations",
        to: "/integrations",
        label: "Integrations",
        icon: Activity,
        match: (pathname) => pathname.startsWith("/integrations"),
      },
    ],
  },
  {
    label: "Preferences",
    items: [
      {
        id: "settings",
        to: "/settings",
        label: "Settings",
        icon: Settings,
        match: (pathname) =>
          pathname.startsWith("/settings") || pathname.startsWith("/profile"),
      },
      {
        id: "about",
        to: "/about",
        label: "About DEVRECALL",
        icon: Info,
        match: (pathname) => pathname.startsWith("/about"),
      },
    ],
  },
];

export const STATUS_META: Record<
  ConnectionState,
  { dotClass: string; label: string; shortLabel: string }
> = {
  checking: {
    dotClass: "bg-zinc-400",
    label: "Checking API...",
    shortLabel: "Checking",
  },
  connected: {
    dotClass: "bg-emerald-400",
    label: "API Connected",
    shortLabel: "Online",
  },
  degraded: {
    dotClass: "bg-amber-400",
    label: "API Degraded",
    shortLabel: "Degraded",
  },
  offline: {
    dotClass: "bg-rose-400",
    label: "API Offline",
    shortLabel: "Offline",
  },
};

function RecentSidebarIcon({ type }: { type: RecentHistoryItem["type"] }) {
  switch (type) {
    case "file":
      return <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400/90" />;
    case "memory":
      return <BrainCircuit className="h-3.5 w-3.5 shrink-0 text-indigo-400/90" />;
    case "project":
      return <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-sky-400/90" />;
    case "pull_request":
      return <GitPullRequest className="h-3.5 w-3.5 shrink-0 text-purple-400/90" />;
    case "agent_run":
      return <Bot className="h-3.5 w-3.5 shrink-0 text-amber-400/90" />;
  }
}

export function Sidebar({
  connectionState,
  version,
  isOpen,
  onClose,
}: SidebarProps) {
  const status = STATUS_META[connectionState];
  const location = useLocation();
  const { recentItems, clearItems } = useRecentHistory();
  const displayVersion = version ? `v${version.replace(/^v/, "")}` : "v0.2";

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") {
      return false;
    }
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(isCollapsed));
    } catch {
      // Ignore storage quota or privacy-mode errors.
    }
  }, [isCollapsed]);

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

  const toggleCollapsed = () => {
    setIsCollapsed((prev) => !prev);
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
        className={`fixed inset-y-0 left-0 z-40 flex w-60 shrink-0 flex-col overflow-x-hidden border-r border-zinc-800/70 bg-[#0d1016] transition-[width,transform] duration-200 ease-in-out lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          isCollapsed ? "lg:w-16" : "lg:w-60"
        } ${isOpen ? "translate-x-0" : "max-lg:-translate-x-full"}`}
      >
        {/* Brand header — clicking toggles collapse on desktop */}
        <div
          className={`flex items-center border-b border-zinc-800/70 py-3.5 ${
            isCollapsed ? "justify-between px-4 lg:justify-center lg:px-2" : "justify-between px-4"
          }`}
        >
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={isCollapsed ? `DEVRECALL ${displayVersion} · ${status.shortLabel} (click to expand)` : "Click to collapse sidebar"}
            className="group flex min-w-0 items-center gap-2.5 rounded-md text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
          >
            <div className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-indigo-500/35 bg-indigo-500/10 text-indigo-400 transition-colors group-hover:border-indigo-400/55 group-hover:bg-indigo-500/15">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-3.5 w-3.5"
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
              <span
                aria-hidden="true"
                className={`absolute -right-0.5 -bottom-0.5 hidden h-2 w-2 rounded-full ring-2 ring-[#0d1016] ${status.dotClass} ${
                  isCollapsed ? "lg:block" : ""
                }`}
              />
            </div>

            <div className={`min-w-0 overflow-hidden whitespace-nowrap ${isCollapsed ? "lg:hidden" : ""}`}>
              <div className="font-mono text-xs font-semibold tracking-wider text-zinc-100">
                DEVRECALL
              </div>
              <div
                role="status"
                aria-live="polite"
                title={status.label}
                className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-zinc-500"
              >
                <span>{displayVersion}</span>
                <span aria-hidden="true">·</span>
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dotClass}`} />
                <span className="text-zinc-400">{status.shortLabel}</span>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Independently scrollable navigation area */}
        <div
          className={`flex-1 overflow-y-auto overflow-x-hidden py-3 ${
            isCollapsed ? "px-2.5 lg:px-2" : "px-2.5"
          }`}
        >
          <nav className={isCollapsed ? "space-y-4 lg:space-y-2.5" : "space-y-4"} aria-label="Primary">
            {NAV_GROUPS.map((group, groupIdx) => (
              <div
                key={group.label}
                className={`space-y-0.5 ${
                  isCollapsed && groupIdx > 0
                    ? "lg:border-t lg:border-zinc-800/60 lg:pt-2.5"
                    : ""
                }`}
              >
                <p
                  className={`px-2.5 pb-1 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase whitespace-nowrap ${
                    isCollapsed ? "lg:hidden" : ""
                  }`}
                >
                  {group.label}
                </p>
                {group.items.map(({ id, to, label, icon: Icon, match }) => {
                  const isActive = match(location.pathname, location.search);
                  return (
                    <Link
                      key={id}
                      to={to}
                      onClick={onClose}
                      title={label}
                      aria-label={label}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex items-center rounded-md py-1.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                        isCollapsed
                          ? "gap-2.5 px-2.5 lg:justify-center lg:gap-0 lg:px-0 lg:py-2"
                          : "gap-2.5 px-2.5"
                      } ${
                        isActive
                          ? "bg-zinc-800/80 text-zinc-100"
                          : "text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-200"
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? "text-zinc-100" : "text-zinc-500"
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={`truncate whitespace-nowrap ${
                          isCollapsed ? "lg:hidden" : ""
                        }`}
                      >
                        {label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Compact Recently Viewed */}
          <section
            aria-label="Recently Viewed"
            className={`mt-5 border-t border-zinc-800/70 pt-3.5 ${
              isCollapsed ? "lg:hidden" : ""
            }`}
          >
            <div className="mb-1 flex items-center justify-between px-2.5">
              <span className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-zinc-500 uppercase">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Recent
              </span>
              {recentItems.length > 0 ? (
                <button
                  type="button"
                  onClick={clearItems}
                  className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[10px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                  aria-label="Clear recent history"
                >
                  <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                  Clear
                </button>
              ) : null}
            </div>

            {recentItems.length === 0 ? (
              <p className="px-2.5 text-[11px] leading-relaxed text-zinc-500">
                Opened memories, files, projects, and PRs appear here.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {recentItems.slice(0, 5).map((item) => (
                  <li key={item.id}>
                    <Link
                      to={item.href}
                      onClick={onClose}
                      className="group flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:bg-zinc-800/40 hover:text-zinc-100"
                      title={item.breadcrumb || item.title}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <RecentSidebarIcon type={item.type} />
                        <span className="truncate">{item.title}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-zinc-600 group-hover:text-zinc-400">
                        {formatRelativeTimestamp(item.viewedAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </aside>
    </>
  );
}
