import { useState, type FormEvent } from "react";
import { CheckCircle2, KeyRound, ShieldCheck } from "lucide-react";
import { useToast } from "../../contexts/ToastContext";
import { changePassword } from "../../services/api";
import { PasswordInput } from "../ui/PasswordInput";

function validateStrongPassword(password: string): string | null {
  if (!password.trim() || password.length < 8) {
    return "New password must be at least 8 characters long.";
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return "New password must include at least one letter and one number.";
  }
  return null;
}

export function ChangePasswordCard() {
  const { showToast } = useToast();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!currentPassword) {
      setErrorMessage("Please enter your current password.");
      return;
    }

    const passwordIssue = validateStrongPassword(newPassword);
    if (passwordIssue) {
      setErrorMessage(passwordIssue);
      return;
    }

    if (newPassword === currentPassword) {
      setErrorMessage("New password must be different from your current password.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("New password and confirmation do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const resp = await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMessage(resp.message);
      showToast(resp.message, "success");
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : "Failed to update password.";
      setErrorMessage(msg);
      showToast(msg, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Password and Session Security"
      className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-6"
    >
      <div className="flex flex-col gap-2 border-b border-zinc-800/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <KeyRound className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Password &amp; Session Security
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Update your PBKDF2-SHA256 account password and revoke other
              active login sessions.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 self-start rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-400 sm:self-auto">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          Revokes other sessions
        </span>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="mt-5 max-w-xl space-y-4"
      >
        {errorMessage ? (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {errorMessage}
          </div>
        ) : null}

        {successMessage ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-100"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <span>{successMessage}</span>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="change-current-password"
            className="block text-xs font-medium text-zinc-300"
          >
            Current Password
          </label>
          <PasswordInput
            id="change-current-password"
            label="Current Password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            placeholder="Enter your current password"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="change-new-password"
              className="block text-xs font-medium text-zinc-300"
            >
              New Password
            </label>
            <PasswordInput
              id="change-new-password"
              label="New Password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="8+ chars, letters & numbers"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="change-confirm-password"
              className="block text-xs font-medium text-zinc-300"
            >
              Confirm New Password
            </label>
            <PasswordInput
              id="change-confirm-password"
              label="Confirm New Password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter new password"
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-zinc-500">
            Your current browser session stays signed in after updating.
          </p>
          <button
            type="submit"
            disabled={isSubmitting}
            className="shrink-0 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? "Updating..." : "Update Password"}
          </button>
        </div>
      </form>
    </section>
  );
}
