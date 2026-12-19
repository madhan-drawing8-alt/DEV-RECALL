interface UserAvatarProps {
  fullName?: string | null;
  username: string;
  size?: "sm" | "md" | "lg";
}

function getUserInitials(fullName: string | null | undefined, username: string): string {
  const source = (fullName || username || "?").trim();
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps["size"]>, string> = {
  sm: "h-7 w-7 text-[11px]",
  md: "h-9 w-9 text-xs",
  lg: "h-12 w-12 text-sm",
};

export function UserAvatar({
  fullName,
  username,
  size = "sm",
}: UserAvatarProps) {
  const initials = getUserInitials(fullName, username);
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full border border-indigo-500/40 bg-indigo-500/15 font-mono font-semibold text-indigo-200 ${SIZE_CLASSES[size]}`}
    >
      {initials}
    </span>
  );
}
