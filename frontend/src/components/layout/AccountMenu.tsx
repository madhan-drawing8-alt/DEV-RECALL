import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  KeyRound,
  LogOut,
  Settings,
  User as UserIcon,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { UserAvatar } from "../ui/UserAvatar";

export function AccountMenu() {
  const { user, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handleOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [menuOpen]);

  if (!user) {
    return null;
  }

  const displayName = user.full_name || user.username;

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      setLogoutConfirmOpen(false);
      setMenuOpen(false);
      showToast("Signed out of your workspace session.", "success");
      navigate("/login", { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <>
      <div ref={containerRef} className="relative shrink-0">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label="Open account menu"
          className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#090b0f] px-2 py-1 text-left transition-colors hover:border-zinc-700 hover:bg-zinc-900/70"
        >
          <UserAvatar
            fullName={user.full_name}
            username={user.username}
            size="sm"
          />
          <div className="hidden min-w-0 max-w-[160px] md:block">
            <p className="truncate text-xs font-medium text-zinc-100">
              {displayName}
            </p>
            <p className="truncate text-[10px] text-zinc-500">{user.email}</p>
          </div>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform ${
              menuOpen ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </button>

        {menuOpen ? (
          <div
            role="menu"
            aria-label="Account menu"
            className="absolute right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-zinc-800 bg-[#10131a] shadow-2xl"
          >
            <div className="flex items-center gap-3 border-b border-zinc-800/80 px-4 py-3">
              <UserAvatar
                fullName={user.full_name}
                username={user.username}
                size="md"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-zinc-100">
                  {displayName}
                </p>
                <p className="truncate text-[11px] text-zinc-400">
                  {user.email}
                </p>
                <p className="truncate font-mono text-[10px] text-zinc-500">
                  @{user.username}
                </p>
              </div>
            </div>

            <div className="p-1.5">
              <Link
                to="/profile"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900 hover:text-white"
              >
                <UserIcon className="h-3.5 w-3.5 text-indigo-400" />
                Developer Profile
              </Link>
              <Link
                to="/settings"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900 hover:text-white"
              >
                <Settings className="h-3.5 w-3.5 text-zinc-400" />
                Account Settings
              </Link>
              <Link
                to="/settings#security"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-900 hover:text-white"
              >
                <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
                Password &amp; Security
              </Link>
            </div>

            <div className="border-t border-zinc-800/80 p-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setLogoutConfirmOpen(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/10"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Sign Out of DEVRECALL"
        description="Signing out revokes your current browser session token. You will need to sign back in to access your workspace."
        confirmLabel="Sign Out"
        submittingLabel="Signing out..."
        isSubmitting={isLoggingOut}
        onConfirm={() => void handleLogout()}
        onCancel={() => setLogoutConfirmOpen(false)}
      />
    </>
  );
}
