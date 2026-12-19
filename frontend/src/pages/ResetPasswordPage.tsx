import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
} from "lucide-react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { PasswordInput } from "../components/ui/PasswordInput";
import { useAuth } from "../contexts/AuthContext";
import {
  confirmPasswordReset,
  validatePasswordResetToken,
} from "../services/api";

function validateStrongPassword(password: string): string | null {
  if (!password.trim() || password.length < 8) {
    return "Password must be at least 8 characters long.";
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Password must include at least one letter and one number.";
  }
  return null;
}

export function ResetPasswordPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [token, setToken] = useState(() => searchParams.get("token")?.trim() ?? "");
  const [tokenState, setTokenState] = useState<
    "missing" | "validating" | "valid" | "invalid"
  >(() => (searchParams.get("token")?.trim() ? "validating" : "missing"));
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | null>(
    null,
  );

  // Strip raw ?token= from URL once read into state so links/referrers remain clean.
  useEffect(() => {
    if (searchParams.has("token")) {
      const next = new URLSearchParams(searchParams);
      next.delete("token");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!token || tokenState !== "validating") {
      return;
    }
    let cancelled = false;
    setTokenError(null);

    validatePasswordResetToken(token)
      .then((res) => {
        if (!cancelled) {
          setExpiresAt(res.expires_at);
          setTokenState("valid");
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setTokenError(
            error instanceof Error
              ? error.message
              : "This password reset token is invalid, expired, or already used.",
          );
          setTokenState("invalid");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, tokenState]);

  if (!authLoading && isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const handleValidateManualToken = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = token.trim();
    if (!cleaned) {
      setTokenError("Enter your password reset token.");
      return;
    }
    setToken(cleaned);
    setTokenState("validating");
  };

  const handleSubmitReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const passwordIssue = validateStrongPassword(newPassword);
    if (passwordIssue) {
      setFormError(passwordIssue);
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const resp = await confirmPasswordReset({
        token,
        new_password: newPassword,
      });
      setResetSuccessMessage(resp.message);
      setNewPassword("");
      setConfirmPassword("");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to reset password with this token.";
      if (message.toLowerCase().includes("token")) {
        setTokenError(message);
        setTokenState("invalid");
      } else {
        setFormError(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#090b0f] px-4 py-12 text-zinc-100">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-500/40 bg-indigo-500/15 text-indigo-400">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="font-mono text-lg font-semibold tracking-wider text-zinc-100">
            DEVRECALL
          </h1>
          <p className="text-xs text-zinc-400">
            Your team&apos;s experience. Every developer&apos;s advantage.
          </p>
        </div>

        <section className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6 shadow-lg">
          <div className="border-b border-zinc-800/80 pb-4">
            <h2 className="text-base font-semibold text-zinc-100">
              Reset password
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Set a new password for your DEVRECALL developer account.
            </p>
          </div>

          {resetSuccessMessage ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-100">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <div className="space-y-1">
                    <p className="font-semibold">Password updated</p>
                    <p className="leading-relaxed text-emerald-100/90">
                      {resetSuccessMessage}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate("/login?reset=success", { replace: true })}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
              >
                Continue to Sign In
              </button>
            </div>
          ) : tokenState === "validating" ? (
            <div className="mt-6 flex items-center justify-center gap-2.5 py-6 text-xs text-zinc-300">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              <span>Verifying password reset link...</span>
            </div>
          ) : tokenState === "invalid" || tokenState === "missing" ? (
            <div className="mt-5 space-y-4">
              {tokenError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span>{tokenError}</span>
                  </div>
                </div>
              ) : null}

              <form
                onSubmit={handleValidateManualToken}
                className="space-y-3"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="reset-token-input"
                    className="block text-xs font-medium text-zinc-300"
                  >
                    Password Reset Token
                  </label>
                  <input
                    id="reset-token-input"
                    type="text"
                    required
                    value={token}
                    onChange={(event) => setToken(event.target.value)}
                    placeholder="Paste your single-use reset token"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  Verify Reset Token
                </button>
              </form>

              <p className="text-center text-xs text-zinc-400">
                Need a new reset link?{" "}
                <Link
                  to="/forgot-password"
                  className="font-medium text-indigo-400 hover:text-indigo-300"
                >
                  Request reset
                </Link>
              </p>
            </div>
          ) : (
            <form
              onSubmit={(event) => void handleSubmitReset(event)}
              className="mt-5 space-y-4"
            >
              {formError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {formError}
                </div>
              ) : null}

              {expiresAt ? (
                <p className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-[11px] text-zinc-400">
                  Reset token verified. Expires{" "}
                  {new Date(expiresAt).toLocaleString()}.
                </p>
              ) : null}

              <div className="space-y-1.5">
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-medium text-zinc-300"
                >
                  New Password
                </label>
                <PasswordInput
                  id="reset-new-password"
                  label="New Password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="At least 8 characters with letters & numbers"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="reset-confirm-password"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Confirm New Password
                </label>
                <PasswordInput
                  id="reset-confirm-password"
                  label="Confirm New Password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Re-enter your new password"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? "Updating password..." : "Reset Password"}
              </button>
            </form>
          )}

          <div className="mt-5 border-t border-zinc-800/80 pt-4 text-center text-xs">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 font-medium text-indigo-400 hover:text-indigo-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Sign In
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
