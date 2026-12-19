import { useState, type FormEvent } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, Mail } from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { ApiClientError, requestPasswordReset } from "../services/api";
import type { ForgotPasswordResponse } from "../types/api";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ForgotPasswordPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [email, setEmail] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [result, setResult] = useState<ForgotPasswordResponse | null>(null);

  if (!authLoading && isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmed = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(trimmed)) {
      setErrorMessage("Enter a valid registered email address.");
      return;
    }

    setIsSubmitting(true);
    try {
      const resp = await requestPasswordReset({ email: trimmed });
      setResult(resp);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 429) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to process password reset request.",
        );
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
            <Mail className="h-5 w-5" aria-hidden="true" />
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
              Forgot password
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Enter your registered email address to request a single-use
              password reset link.
            </p>
          </div>

          {result ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-100">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <div className="space-y-1.5">
                    <p className="font-semibold">Request processed</p>
                    <p className="leading-relaxed text-emerald-100/90">
                      {result.message}
                    </p>
                  </div>
                </div>
              </div>

              {!result.email_delivery_configured ? (
                <div
                  role="status"
                  className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-100"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        Email delivery is not configured
                      </p>
                      <p className="leading-relaxed text-amber-200/90">
                        {result.delivery_notice}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-zinc-400">
                  {result.delivery_notice}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs">
                <button
                  type="button"
                  onClick={() => setResult(null)}
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  Try another email
                </button>
                <Link
                  to="/reset-password"
                  className="font-medium text-indigo-400 hover:text-indigo-300"
                >
                  Have a reset token?
                </Link>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(event) => void handleSubmit(event)}
              className="mt-5 space-y-4"
            >
              {errorMessage ? (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {errorMessage}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <label
                  htmlFor="forgot-email"
                  className="block text-xs font-medium text-zinc-300"
                >
                  Registered Email Address
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="engineer@company.com"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? "Submitting request..." : "Request Password Reset"}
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
