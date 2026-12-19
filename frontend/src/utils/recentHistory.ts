import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../contexts/AuthContext";

export type RecentResourceType =
  | "memory"
  | "file"
  | "project"
  | "pull_request"
  | "agent_run";

export interface RecentHistoryItem {
  id: string;
  type: RecentResourceType;
  title: string;
  subtitle?: string;
  breadcrumb?: string;
  href: string;
  viewedAt: string;
}

const ITEMS_KEY_PREFIX = "devrecall_recent_items_v1:";
const QUERIES_KEY_PREFIX = "devrecall_recent_queries_v1:";
const RECENT_UPDATED_EVENT = "devrecall:recent-history-updated";

export const MAX_RECENT_ITEMS = 25;
export const MAX_RECENT_QUERIES = 8;

const ALLOWED_TYPES: ReadonlySet<string> = new Set([
  "memory",
  "file",
  "project",
  "pull_request",
  "agent_run",
]);

function getItemsStorageKey(userId: string): string {
  return `${ITEMS_KEY_PREFIX}${userId}`;
}

function getQueriesStorageKey(userId: string): string {
  return `${QUERIES_KEY_PREFIX}${userId}`;
}

function sanitizeSafeHref(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return null;
  }
  return trimmed;
}

function sanitizeText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return undefined;
  }
  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength - 3).trimEnd()}...`
    : normalized;
}

function notifyHistoryChange(userId: string): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(RECENT_UPDATED_EVENT, { detail: { userId } }),
    );
  }
}

export function getRecentItems(userId: string | undefined | null): RecentHistoryItem[] {
  if (!userId || typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(getItemsStorageKey(userId));
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const valid: RecentHistoryItem[] = [];
    for (const candidate of parsed) {
      if (typeof candidate !== "object" || candidate === null) {
        continue;
      }
      const record = candidate as Record<string, unknown>;
      const type =
        typeof record.type === "string" && ALLOWED_TYPES.has(record.type)
          ? (record.type as RecentResourceType)
          : null;
      const id = sanitizeText(record.id, 240);
      const title = sanitizeText(record.title, 160);
      const href =
        typeof record.href === "string" ? sanitizeSafeHref(record.href) : null;
      const viewedAt =
        typeof record.viewedAt === "string" && record.viewedAt.trim()
          ? record.viewedAt
          : null;
      if (!type || !id || !title || !href || !viewedAt) {
        continue;
      }
      valid.push({
        id,
        type,
        title,
        subtitle: sanitizeText(record.subtitle, 120),
        breadcrumb: sanitizeText(record.breadcrumb, 180),
        href,
        viewedAt,
      });
      if (valid.length >= MAX_RECENT_ITEMS) {
        break;
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export function recordRecentItem(
  userId: string | undefined | null,
  entry: Omit<RecentHistoryItem, "viewedAt">,
): void {
  if (!userId || typeof window === "undefined") {
    return;
  }
  const safeHref = sanitizeSafeHref(entry.href);
  const safeId = sanitizeText(entry.id, 240);
  const safeTitle = sanitizeText(entry.title, 160);
  if (!safeHref || !safeId || !safeTitle || !ALLOWED_TYPES.has(entry.type)) {
    return;
  }

  const nextItem: RecentHistoryItem = {
    id: safeId,
    type: entry.type,
    title: safeTitle,
    subtitle: sanitizeText(entry.subtitle, 120),
    breadcrumb: sanitizeText(entry.breadcrumb, 180),
    href: safeHref,
    viewedAt: new Date().toISOString(),
  };

  try {
    const existing = getRecentItems(userId).filter((item) => item.id !== nextItem.id);
    const updated = [nextItem, ...existing].slice(0, MAX_RECENT_ITEMS);
    window.localStorage.setItem(
      getItemsStorageKey(userId),
      JSON.stringify(updated),
    );
    notifyHistoryChange(userId);
  } catch {
    // Ignore storage quota / privacy mode errors silently.
  }
}

export function removeRecentItem(
  userId: string | undefined | null,
  itemId: string,
): void {
  if (!userId || typeof window === "undefined") {
    return;
  }
  try {
    const filtered = getRecentItems(userId).filter((item) => item.id !== itemId);
    window.localStorage.setItem(
      getItemsStorageKey(userId),
      JSON.stringify(filtered),
    );
    notifyHistoryChange(userId);
  } catch {
    // Ignore storage errors silently.
  }
}

export function clearRecentItems(userId: string | undefined | null): void {
  if (!userId || typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(getItemsStorageKey(userId));
    notifyHistoryChange(userId);
  } catch {
    // Ignore storage errors silently.
  }
}

export function getRecentQueries(userId: string | undefined | null): string[] {
  if (!userId || typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(getQueriesStorageKey(userId));
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((entry) => sanitizeText(entry, 120))
      .filter((entry): entry is string => Boolean(entry))
      .slice(0, MAX_RECENT_QUERIES);
  } catch {
    return [];
  }
}

export function recordRecentQuery(
  userId: string | undefined | null,
  query: string,
): void {
  if (!userId || typeof window === "undefined") {
    return;
  }
  const clean = sanitizeText(query, 120);
  if (!clean || clean.length < 2) {
    return;
  }
  try {
    const existing = getRecentQueries(userId).filter(
      (item) => item.toLowerCase() !== clean.toLowerCase(),
    );
    const updated = [clean, ...existing].slice(0, MAX_RECENT_QUERIES);
    window.localStorage.setItem(
      getQueriesStorageKey(userId),
      JSON.stringify(updated),
    );
    notifyHistoryChange(userId);
  } catch {
    // Ignore storage errors silently.
  }
}

export function clearRecentQueries(userId: string | undefined | null): void {
  if (!userId || typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(getQueriesStorageKey(userId));
    notifyHistoryChange(userId);
  } catch {
    // Ignore storage errors silently.
  }
}

export function formatRelativeTimestamp(isoString: string): string {
  const timestamp = Date.parse(isoString);
  if (Number.isNaN(timestamp)) {
    return "";
  }
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) {
    return "Just now";
  }
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return `${diffDays}d ago`;
  }
  return new Date(timestamp).toLocaleDateString();
}

export function useRecentHistory() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [recentItems, setRecentItems] = useState<RecentHistoryItem[]>(() =>
    getRecentItems(userId),
  );
  const [recentQueries, setRecentQueries] = useState<string[]>(() =>
    getRecentQueries(userId),
  );

  useEffect(() => {
    setRecentItems(getRecentItems(userId));
    setRecentQueries(getRecentQueries(userId));
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setRecentItems([]);
      setRecentQueries([]);
      return;
    }

    const sync = () => {
      setRecentItems(getRecentItems(userId));
      setRecentQueries(getRecentQueries(userId));
    };

    const handleCustom = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string }>).detail;
      if (!detail || detail.userId === userId) {
        sync();
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === getItemsStorageKey(userId) ||
        event.key === getQueriesStorageKey(userId)
      ) {
        sync();
      }
    };

    window.addEventListener(RECENT_UPDATED_EVENT, handleCustom);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(RECENT_UPDATED_EVENT, handleCustom);
      window.removeEventListener("storage", handleStorage);
    };
  }, [userId]);

  const addRecentItem = useCallback(
    (entry: Omit<RecentHistoryItem, "viewedAt">) => {
      recordRecentItem(userId, entry);
    },
    [userId],
  );

  const deleteRecentItem = useCallback(
    (itemId: string) => {
      removeRecentItem(userId, itemId);
    },
    [userId],
  );

  const clearItems = useCallback(() => {
    clearRecentItems(userId);
  }, [userId]);

  const addRecentQuery = useCallback(
    (query: string) => {
      recordRecentQuery(userId, query);
    },
    [userId],
  );

  const clearQueries = useCallback(() => {
    clearRecentQueries(userId);
  }, [userId]);

  return {
    recentItems,
    recentQueries,
    addRecentItem,
    deleteRecentItem,
    clearItems,
    addRecentQuery,
    clearQueries,
  };
}
