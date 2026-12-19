import { useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  id: string;
  label?: string;
}

export function PasswordInput({
  id,
  label,
  className = "",
  ...rest
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const toggleLabel = label
    ? visible
      ? `Hide ${label.toLowerCase()}`
      : `Show ${label.toLowerCase()}`
    : visible
      ? "Hide password"
      : "Show password";

  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? "text" : "password"}
        className={`w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-3 pr-10 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none ${className}`}
        {...rest}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={toggleLabel}
        aria-pressed={visible}
        className="absolute inset-y-0 right-0 flex items-center px-3 text-zinc-400 transition-colors hover:text-zinc-200 focus:outline-none focus-visible:text-indigo-300"
      >
        {visible ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
