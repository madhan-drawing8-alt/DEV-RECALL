import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  BrainCircuit,
  Clock,
  Code2,
  CornerDownLeft,
  FileCode2,
  FolderGit2,
  GitPullRequest,
  History,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import {
  ApiClientError,
  fetchAgentRuns,
  fetchGitHubStatus,
  fetchProjectPullRequests,
  fetchProjects,
  recallExperiences,
  searchExperiences,
  searchIndexedCode,
} from "../../services/api";
import type {
  AgentRunResponse,
  CodeSearchHit,
  Experience,
  GitHubStatusResponse,
  Project,
  PullRequestSummary,
  RecalledExperienceItem,
} from "../../types/api";
import {
  formatRelativeTimestamp,
  type RecentHistoryItem,
  useRecentHistory,
} from "../../utils/recentHistory";
import { extractRecordedOutcome } from "../../utils/statusLabels";
import { StatusBadge } from "../ui/StatusBadge";

const UNIVERSAL_EXAMPLE_QUERIES = [
  { label: "JWT authentication", hint: "Memories" },
  { label: "verify_password", hint: "Code" },
  { label: "OAuthCallbackLogFilter", hint: "Code" },
  { label: "Database connection timeout", hint: "Memories" },
] as const;

interface UniversalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

type SearchResultGroup =
  | "code"
  | "memory"
  | "project"
  | "agent_run"
  | "pull_request";

interface UniversalSearchResult {
  id: string;
  group: SearchResultGroup;
  typeLabel: string;
  title: string;
  snippet?: string;
  locationLabel: string;
  projectOrRepo?: string;
  lineRange?: string;
  statusLabel?: string;
  statusVariant?: "success" | "warning" | "error" | "info" | "neutral";
  sourceTag: string;
  href: string;
}

interface SourceStatusNote {
  source: string;
  status: "disabled" | "unavailable";
  message: string;
}

type PaletteActionItem =
  | { kind: "result"; key: string; result: UniversalSearchResult }
  | { kind: "recent_item"; key: string; item: RecentHistoryItem }
  | { kind: "recent_query"; key: string; query: string };

interface LinkedProjectPrEntry {
  project: Project;
  pr: PullRequestSummary;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: string }).name === "AbortError"
  );
}

function truncate(text: string | null | undefined, maxLen: number): string {
  if (!text) {
    return "";
  }
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) {
    return clean;
  }
  return `${clean.slice(0, maxLen - 3).trimEnd()}...`;
}

function isTokenExpired(expiresAt: string | null): boolean {
  if (!expiresAt) {
    return false;
  }
  const ms = new Date(expiresAt).getTime();
  return !Number.isNaN(ms) && ms <= Date.now();
}

function verificationVariant(
  status: string,
): "success" | "warning" | "neutral" {
  if (status === "verified") {
    return "success";
  }
  if (status === "deprecated") {
    return "warning";
  }
  return "neutral";
}

function formatVerification(status: string): string {
  if (status === "verified") {
    return "Verified";
  }
  if (status === "deprecated") {
    return "Deprecated";
  }
  return "Unverified";
}

function formatCodeType(hit: CodeSearchHit): string {
  if (hit.chunk_type === "function" || hit.chunk_type === "method") {
    return "Code Function";
  }
  if (hit.chunk_type === "class") {
    return "Code Class";
  }
  return "Code Chunk";
}

function GroupIcon({ group }: { group: SearchResultGroup }) {
  switch (group) {
    case "code":
      return <Code2 className="h-4 w-4 shrink-0 text-emerald-400" />;
    case "memory":
      return <BrainCircuit className="h-4 w-4 shrink-0 text-indigo-400" />;
    case "project":
      return <FolderGit2 className="h-4 w-4 shrink-0 text-sky-400" />;
    case "agent_run":
      return <Bot className="h-4 w-4 shrink-0 text-amber-400" />;
    case "pull_request":
      return <GitPullRequest className="h-4 w-4 shrink-0 text-purple-400" />;
  }
}

function RecentItemIcon({ type }: { type: RecentHistoryItem["type"] }) {
  switch (type) {
    case "file":
      return <FileCode2 className="h-4 w-4 shrink-0 text-emerald-400" />;
    case "memory":
      return <BrainCircuit className="h-4 w-4 shrink-0 text-indigo-400" />;
    case "project":
      return <FolderGit2 className="h-4 w-4 shrink-0 text-sky-400" />;
    case "pull_request":
      return <GitPullRequest className="h-4 w-4 shrink-0 text-purple-400" />;
    case "agent_run":
      return <Bot className="h-4 w-4 shrink-0 text-amber-400" />;
  }
}

export function UniversalSearchModal({
  open,
  onClose,
}: UniversalSearchModalProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { recentItems, recentQueries, addRecentQuery, clearItems, clearQueries } =
    useRecentHistory();

  const [query, setQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [results, setResults] = useState<UniversalSearchResult[]>([]);
  const [sourceNotes, setSourceNotes] = useState<SourceStatusNote[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Lightweight session cache while the overlay stays open to avoid hammering list/PR endpoints on keystrokes.
  const cacheRef = useRef<{
    userId: string | null;
    projects: Project[] | null;
    agentRuns: AgentRunResponse[] | null;
    githubStatus: GitHubStatusResponse | null;
    pulls: LinkedProjectPrEntry[] | null;
    pullsNotice: SourceStatusNote | null;
  }>({
    userId: null,
    projects: null,
    agentRuns: null,
    githubStatus: null,
    pulls: null,
    pullsNotice: null,
  });

  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (cacheRef.current.userId !== currentUserId) {
      cacheRef.current = {
        userId: currentUserId,
        projects: null,
        agentRuns: null,
        githubStatus: null,
        pulls: null,
        pullsNotice: null,
      };
    }
  }, [user?.id]);

  useEffect(() => {
    if (!open) {
      cacheRef.current = {
        userId: user?.id ?? null,
        projects: null,
        agentRuns: null,
        githubStatus: null,
        pulls: null,
        pullsNotice: null,
      };
      return;
    }
    setSelectedIndex(0);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, user?.id]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSourceNotes([]);
      setIsSearching(false);
      setHasSearched(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      const lowerQ = trimmed.toLowerCase();
      const notes: SourceStatusNote[] = [];

      const projectsPromise = cacheRef.current.projects
        ? Promise.resolve(cacheRef.current.projects)
        : fetchProjects(1, 50, controller.signal).then((res) => {
            cacheRef.current.projects = res.items;
            return res.items;
          });

      const runsPromise = cacheRef.current.agentRuns
        ? Promise.resolve(cacheRef.current.agentRuns)
        : fetchAgentRuns({ page: 1, pageSize: 30 }, controller.signal).then(
            (res) => {
              cacheRef.current.agentRuns = res.items;
              return res.items;
            },
          );

      const githubStatusPromise = cacheRef.current.githubStatus
        ? Promise.resolve(cacheRef.current.githubStatus)
        : fetchGitHubStatus(controller.signal).then((res) => {
            cacheRef.current.githubStatus = res;
            return res;
          });

      const [codeSettled, keywordSettled, recallSettled, projectsSettled, runsSettled, ghSettled] =
        await Promise.allSettled([
          searchIndexedCode({ q: trimmed, limit: 6 }, controller.signal),
          searchExperiences(
            { query: trimmed, page: 1, pageSize: 6 },
            controller.signal,
          ),
          recallExperiences(
            { query: trimmed, budget: "low", limit: 6 },
            controller.signal,
          ),
          projectsPromise,
          runsPromise,
          githubStatusPromise,
        ]);

      if (controller.signal.aborted) {
        return;
      }

      const aggregated: UniversalSearchResult[] = [];

      // 1. Repository Code (SQLite FTS5)
      if (codeSettled.status === "fulfilled") {
        for (const hit of codeSettled.value.items) {
          const explorerHref = `/projects/${hit.project_id}/repository?path=${encodeURIComponent(hit.file_path)}&ref=${encodeURIComponent(hit.branch)}&startLine=${hit.start_line}&endLine=${hit.end_line}`;
          aggregated.push({
            id: `code:${hit.chunk_id}`,
            group: "code",
            typeLabel: formatCodeType(hit),
            title: hit.symbol_name || hit.file_path.split("/").pop() || hit.file_path,
            snippet: truncate(hit.content, 140),
            locationLabel: hit.file_path,
            projectOrRepo: hit.repository_full_name || hit.project_name,
            lineRange: `L${hit.start_line}–L${hit.end_line}`,
            statusLabel: hit.language ?? undefined,
            statusVariant: "info",
            sourceTag: "Indexed Code",
            href: explorerHref,
          });
        }
      } else if (!isAbortError(codeSettled.reason)) {
        notes.push({
          source: "Repository Code",
          status: "unavailable",
          message: "Indexed code search could not be queried.",
        });
      }

      // 2. Engineering Memories (Keyword + Hindsight Semantic Recall)
      const memoryById = new Map<
        string,
        { exp: Experience; snippet: string; sources: string[]; score?: number | null }
      >();

      if (keywordSettled.status === "fulfilled") {
        for (const exp of keywordSettled.value.items) {
          memoryById.set(exp.id, {
            exp,
            snippet: truncate(exp.resolution || exp.description, 150),
            sources: ["Keyword"],
          });
        }
      } else if (!isAbortError(keywordSettled.reason)) {
        notes.push({
          source: "Memory Keyword Search",
          status: "unavailable",
          message: "SQLite memory search failed.",
        });
      }

      if (recallSettled.status === "fulfilled") {
        const recallResp = recallSettled.value;
        if (recallResp.hindsight_status === "ok") {
          recallResp.items.forEach((item: RecalledExperienceItem) => {
            const existing = memoryById.get(item.experience.id);
            if (existing) {
              if (!existing.sources.includes("Memory Recall")) {
                existing.sources.push("Memory Recall");
              }
              existing.score = item.score;
            } else {
              memoryById.set(item.experience.id, {
                exp: item.experience,
                snippet: truncate(
                  item.matched_text ||
                    item.experience.resolution ||
                    item.experience.description,
                  150,
                ),
                sources: ["Memory Recall"],
                score: item.score,
              });
            }
          });
        } else if (recallResp.hindsight_status === "disabled") {
          notes.push({
            source: "Hindsight Recall",
            status: "disabled",
            message: "Semantic recall is disabled; showing keyword results.",
          });
        } else {
          notes.push({
            source: "Hindsight Recall",
            status: "unavailable",
            message:
              recallResp.error ||
              "Hindsight is temporarily unreachable; keyword results still work.",
          });
        }
      } else if (!isAbortError(recallSettled.reason)) {
        notes.push({
          source: "Hindsight Recall",
          status: "unavailable",
          message: "Semantic memory recall request failed.",
        });
      }

      for (const entry of memoryById.values()) {
        const { exp, sources } = entry;
        const outcome = extractRecordedOutcome(exp);
        const statusLabel =
          outcome === "rejected"
            ? "Rejected"
            : formatVerification(exp.verification_status);
        const statusVariant =
          outcome === "rejected"
            ? "error"
            : verificationVariant(exp.verification_status);
        aggregated.push({
          id: `memory:${exp.id}`,
          group: "memory",
          typeLabel: `Engineering Memory · ${exp.experience_type}`,
          title: exp.title,
          snippet: entry.snippet,
          locationLabel: `Engineering Memories → ${exp.project_name}`,
          projectOrRepo: exp.project_name,
          statusLabel,
          statusVariant,
          sourceTag: sources.join(" + "),
          href: `/memories?experienceId=${encodeURIComponent(exp.id)}`,
        });
      }

      // 3. Projects (from user's projects list)
      let loadedProjects: Project[] = [];
      if (projectsSettled.status === "fulfilled") {
        loadedProjects = projectsSettled.value;
        for (const project of loadedProjects) {
          const matches =
            project.name.toLowerCase().includes(lowerQ) ||
            (project.description ?? "").toLowerCase().includes(lowerQ) ||
            project.technologies.some((t) => t.toLowerCase().includes(lowerQ)) ||
            (project.github_link?.full_name ?? "").toLowerCase().includes(lowerQ);
          if (matches) {
            aggregated.push({
              id: `project:${project.id}`,
              group: "project",
              typeLabel: "Project",
              title: project.name,
              snippet: truncate(
                project.description ||
                  (project.technologies.length > 0
                    ? `Tech: ${project.technologies.join(", ")}`
                    : "Project workspace"),
                140,
              ),
              locationLabel: `Projects → ${project.name}`,
              projectOrRepo: project.github_link?.full_name,
              statusLabel: `${project.experience_count} ${
                project.experience_count === 1 ? "memory" : "memories"
              }`,
              statusVariant: "neutral",
              sourceTag: "Projects",
              href: `/projects/${project.id}`,
            });
          }
        }
      } else if (!isAbortError(projectsSettled.reason)) {
        notes.push({
          source: "Projects",
          status: "unavailable",
          message: "Could not load projects for filtering.",
        });
      }

      // 4. AI Agent History
      if (runsSettled.status === "fulfilled") {
        for (const run of runsSettled.value) {
          const matches =
            run.problem_statement.toLowerCase().includes(lowerQ) ||
            run.recommendation.toLowerCase().includes(lowerQ) ||
            (run.outcome_notes ?? "").toLowerCase().includes(lowerQ) ||
            run.outcome_status.toLowerCase().includes(lowerQ) ||
            (run.project_name ?? "").toLowerCase().includes(lowerQ);
          if (matches) {
            aggregated.push({
              id: `agent:${run.id}`,
              group: "agent_run",
              typeLabel: `Agent Run · ${run.recommended_action}`,
              title: truncate(run.problem_statement, 90),
              snippet: truncate(run.recommendation, 140),
              locationLabel: `AI Agent → ${run.project_name || "Workspace"}`,
              projectOrRepo: run.project_name ?? undefined,
              statusLabel:
                run.outcome_status === "successfully_tested"
                  ? "Successfully Tested"
                  : run.outcome_status,
              statusVariant:
                run.outcome_status === "successfully_tested"
                  ? "success"
                  : run.outcome_status === "rejected"
                    ? "error"
                    : "neutral",
              sourceTag: "Agent History",
              href: `/agent?runId=${encodeURIComponent(run.id)}`,
            });
          }
        }
      } else if (!isAbortError(runsSettled.reason)) {
        notes.push({
          source: "AI Agent History",
          status: "unavailable",
          message: "Could not search recent agent runs.",
        });
      }

      // 5. Pull Requests (from linked GitHub projects when connected & valid)
      if (ghSettled.status === "fulfilled") {
        const gh = ghSettled.value;
        const linkedProjects = loadedProjects
          .filter((proj) => Boolean(proj.github_link))
          .slice(0, 3);

        if (linkedProjects.length > 0) {
          if (!gh.enabled || !gh.configured) {
            notes.push({
              source: "Pull Requests",
              status: "disabled",
              message: "GitHub App is not configured on backend.",
            });
          } else if (!gh.connected) {
            notes.push({
              source: "Pull Requests",
              status: "unavailable",
              message: "Connect GitHub in Settings to search pull requests.",
            });
          } else if (isTokenExpired(gh.token_expires_at)) {
            notes.push({
              source: "Pull Requests",
              status: "unavailable",
              message:
                "GitHub OAuth session expired — reconnect in Settings to search PRs.",
            });
          } else {
            let prEntries = cacheRef.current.pulls;
            if (!prEntries) {
              const prSettledList = await Promise.allSettled(
                linkedProjects.map(async (project) => {
                  const res = await fetchProjectPullRequests(
                    project.id,
                    { state: "all", page: 1, pageSize: 15 },
                    controller.signal,
                  );
                  return res.items.map((pr) => ({ project, pr }));
                }),
              );
              if (controller.signal.aborted) {
                return;
              }
              const collected: LinkedProjectPrEntry[] = [];
              let permissionError = false;
              let prFetchFailed = false;
              for (const item of prSettledList) {
                if (item.status === "fulfilled") {
                  collected.push(...item.value);
                } else if (!isAbortError(item.reason)) {
                  if (
                    item.reason instanceof ApiClientError &&
                    item.reason.code === "github_pr_permission_required"
                  ) {
                    permissionError = true;
                  } else {
                    prFetchFailed = true;
                  }
                }
              }
              prEntries = collected;
              cacheRef.current.pulls = prEntries;
              if (permissionError) {
                cacheRef.current.pullsNotice = {
                  source: "Pull Requests",
                  status: "unavailable",
                  message:
                    "GitHub App Pull Requests permission is missing on the linked installation.",
                };
              } else if (prFetchFailed && collected.length === 0) {
                cacheRef.current.pullsNotice = {
                  source: "Pull Requests",
                  status: "unavailable",
                  message: "Could not load pull requests from GitHub.",
                };
              } else {
                cacheRef.current.pullsNotice = null;
              }
            }

            if (cacheRef.current.pullsNotice) {
              notes.push(cacheRef.current.pullsNotice);
            }

            for (const { project, pr } of prEntries ?? []) {
              const prNumToken = `#${pr.number}`;
              const matches =
                pr.title.toLowerCase().includes(lowerQ) ||
                prNumToken.includes(lowerQ) ||
                String(pr.number) === lowerQ ||
                (pr.body_preview ?? "").toLowerCase().includes(lowerQ) ||
                pr.head_ref.toLowerCase().includes(lowerQ) ||
                pr.author_login.toLowerCase().includes(lowerQ);
              if (matches) {
                const stateParam =
                  pr.state === "closed" ? "closed" : "open";
                aggregated.push({
                  id: `pr:${project.id}:${pr.number}`,
                  group: "pull_request",
                  typeLabel: "Pull Request",
                  title: `#${pr.number} ${pr.title}`,
                  snippet: truncate(
                    pr.body_preview ||
                      `${pr.head_ref} -> ${pr.base_ref} by @${pr.author_login}`,
                    140,
                  ),
                  locationLabel: `Projects → ${project.name} → Pull Requests → PR #${pr.number}`,
                  projectOrRepo: project.github_link?.full_name || project.name,
                  statusLabel: pr.merged_at ? "merged" : pr.state,
                  statusVariant: pr.merged_at
                    ? "info"
                    : pr.state === "open"
                      ? "success"
                      : "neutral",
                  sourceTag: "GitHub Read-Only",
                  href: `/projects/${project.id}/pull-requests?pr=${pr.number}&state=${stateParam}`,
                });
              }
            }
          }
        }
      }

      setResults(aggregated);
      setSourceNotes(notes);
      setHasSearched(true);
      setIsSearching(false);
      setSelectedIndex(0);
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const groupedResults = useMemo(() => {
    const groups: Array<{
      key: SearchResultGroup;
      label: string;
      items: UniversalSearchResult[];
    }> = [
      { key: "code", label: "Repository Code", items: [] },
      { key: "memory", label: "Engineering Memories", items: [] },
      { key: "project", label: "Projects", items: [] },
      { key: "agent_run", label: "AI Agent History", items: [] },
      { key: "pull_request", label: "Pull Requests", items: [] },
    ];
    for (const item of results) {
      const target = groups.find((g) => g.key === item.group);
      target?.items.push(item);
    }
    return groups.filter((g) => g.items.length > 0);
  }, [results]);

  const isEmptyQueryMode = query.trim().length < 2;

  const flatActions = useMemo<PaletteActionItem[]>(() => {
    if (isEmptyQueryMode) {
      const list: PaletteActionItem[] = [];
      for (const item of recentItems.slice(0, 8)) {
        list.push({ kind: "recent_item", key: `ri:${item.id}`, item });
      }
      for (const q of recentQueries.slice(0, 5)) {
        list.push({ kind: "recent_query", key: `rq:${q}`, query: q });
      }
      return list;
    }
    const list: PaletteActionItem[] = [];
    for (const group of groupedResults) {
      for (const result of group.items) {
        list.push({ kind: "result", key: result.id, result });
      }
    }
    return list;
  }, [groupedResults, isEmptyQueryMode, recentItems, recentQueries]);

  const actionIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    flatActions.forEach((action, index) => {
      map.set(action.key, index);
    });
    return map;
  }, [flatActions]);

  useEffect(() => {
    if (selectedIndex >= flatActions.length) {
      setSelectedIndex(Math.max(0, flatActions.length - 1));
    }
  }, [flatActions.length, selectedIndex]);

  useEffect(() => {
    const el = itemRefs.current[selectedIndex];
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex]);

  const activateAction = (action: PaletteActionItem) => {
    if (action.kind === "recent_query") {
      setQuery(action.query);
      setSelectedIndex(0);
      inputRef.current?.focus();
      return;
    }
    if (action.kind === "recent_item") {
      onClose();
      navigate(action.item.href);
      return;
    }
    if (query.trim().length >= 2) {
      addRecentQuery(query.trim());
    }
    onClose();
    navigate(action.result.href);
  };

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-3 pt-12 sm:p-6 sm:pt-16"
      role="dialog"
      aria-modal="true"
      aria-label="Universal Search"
      onClick={onClose}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#0d1016] shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
            return;
          }
          if (event.key === "ArrowDown" && flatActions.length > 0) {
            event.preventDefault();
            setSelectedIndex((prev) => (prev + 1) % flatActions.length);
            return;
          }
          if (event.key === "ArrowUp" && flatActions.length > 0) {
            event.preventDefault();
            setSelectedIndex((prev) =>
              prev <= 0 ? flatActions.length - 1 : prev - 1,
            );
            return;
          }
          if (event.key === "Enter" && flatActions[selectedIndex]) {
            event.preventDefault();
            activateAction(flatActions[selectedIndex]);
          }
        }}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-3 border-b border-zinc-800/80 px-4 py-3.5">
          {isSearching ? (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-indigo-400"
              aria-hidden="true"
            />
          ) : (
            <Search
              className="h-4 w-4 shrink-0 text-zinc-400"
              aria-hidden="true"
            />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search memories, functions, files, projects, agent runs, or PRs..."
            aria-label="Universal search query"
            className="min-w-0 flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setResults([]);
                setSourceNotes([]);
                setHasSearched(false);
                inputRef.current?.focus();
              }}
              className="rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              aria-label="Clear search query"
            >
              Clear
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Independent source warning / availability bar */}
        {!isEmptyQueryMode && sourceNotes.length > 0 ? (
          <div className="border-b border-zinc-800/70 bg-amber-500/5 px-4 py-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-amber-200/90">
              {sourceNotes.map((note) => (
                <span key={note.source} className="inline-flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                  <span className="font-medium">{note.source}:</span>
                  <span className="text-amber-200/80">{note.message}</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {/* Results / Empty / Recent Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          {isEmptyQueryMode ? (
            <div className="space-y-5">
              {recentItems.length > 0 ? (
                <section aria-label="Recently Viewed">
                  <div className="mb-2 flex items-center justify-between px-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                      <History className="h-3.5 w-3.5" />
                      Recently Viewed
                    </span>
                    <button
                      type="button"
                      onClick={clearItems}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear
                    </button>
                  </div>
                  <div className="space-y-1">
                    {recentItems.slice(0, 8).map((item) => {
                      const idx = actionIndexByKey.get(`ri:${item.id}`) ?? -1;
                      const isActive = idx === selectedIndex;
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            if (idx >= 0) {
                              itemRefs.current[idx] = el;
                            }
                          }}
                          type="button"
                          onMouseEnter={() => {
                            if (idx >= 0) {
                              setSelectedIndex(idx);
                            }
                          }}
                          onClick={() =>
                            activateAction({
                              kind: "recent_item",
                              key: `ri:${item.id}`,
                              item,
                            })
                          }
                          className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                            isActive
                              ? "bg-indigo-500/15 text-zinc-100 ring-1 ring-indigo-500/40"
                              : "text-zinc-300 hover:bg-zinc-900"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <RecentItemIcon type={item.type} />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-zinc-100">
                                {item.title}
                              </p>
                              <p className="truncate text-xs text-zinc-500">
                                {item.breadcrumb || item.subtitle || item.type}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                            {formatRelativeTimestamp(item.viewedAt)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {recentQueries.length > 0 ? (
                <section aria-label="Recent Searches">
                  <div className="mb-2 flex items-center justify-between px-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                      <Clock className="h-3.5 w-3.5" />
                      Recent Searches
                    </span>
                    <button
                      type="button"
                      onClick={clearQueries}
                      className="rounded px-1.5 py-0.5 text-[11px] text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="space-y-1">
                    {recentQueries.slice(0, 5).map((q) => {
                      const idx = actionIndexByKey.get(`rq:${q}`) ?? -1;
                      const isActive = idx === selectedIndex;
                      return (
                        <button
                          key={q}
                          ref={(el) => {
                            if (idx >= 0) {
                              itemRefs.current[idx] = el;
                            }
                          }}
                          type="button"
                          onMouseEnter={() => {
                            if (idx >= 0) {
                              setSelectedIndex(idx);
                            }
                          }}
                          onClick={() =>
                            activateAction({
                              kind: "recent_query",
                              key: `rq:${q}`,
                              query: q,
                            })
                          }
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                            isActive
                              ? "bg-indigo-500/15 text-zinc-100 ring-1 ring-indigo-500/40"
                              : "text-zinc-300 hover:bg-zinc-900"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                            <span className="truncate">{q}</span>
                          </span>
                          <span className="text-[11px] text-zinc-500">
                            Search again
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              <div className="space-y-3 rounded-xl border border-zinc-800/70 bg-zinc-900/40 px-4 py-4 text-xs text-zinc-400">
                <div>
                  <p className="font-medium text-zinc-200">
                    Type at least 2 characters to search across DEVRECALL
                  </p>
                  <p className="mt-1 leading-relaxed text-zinc-500">
                    Searches indexed repository code, engineering memories
                    (keyword and Hindsight semantic recall), owned projects, AI
                    agent history, and connected GitHub pull requests — without
                    sending private code to any LLM.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-500">
                    Sources:
                  </span>
                  <StatusBadge variant="neutral">Code</StatusBadge>
                  <StatusBadge variant="neutral">Memories</StatusBadge>
                  <StatusBadge variant="neutral">Projects</StatusBadge>
                  <StatusBadge variant="neutral">Agent Runs</StatusBadge>
                  <StatusBadge variant="neutral">Pull Requests</StatusBadge>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500">
                    <Sparkles className="h-3 w-3 text-indigo-400" />
                    Try examples:
                  </span>
                  {UNIVERSAL_EXAMPLE_QUERIES.map((example) => (
                    <button
                      key={example.label}
                      type="button"
                      onClick={() => {
                        setQuery(example.label);
                        setSelectedIndex(0);
                        inputRef.current?.focus();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 transition-colors hover:border-indigo-500/40 hover:bg-indigo-500/10 hover:text-indigo-200"
                    >
                      <span>{example.label}</span>
                      <span className="text-[10px] text-zinc-500">
                        {example.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : isSearching && results.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-400">
              Searching engineering workspace...
            </div>
          ) : hasSearched && results.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 px-4 py-10 text-center">
              <p className="text-sm font-medium text-zinc-200">
                No results found for &ldquo;{query.trim()}&rdquo;
              </p>
              <p className="mx-auto mt-1.5 max-w-md text-xs text-zinc-500">
                Try a function name, file path, bug keyword, project name, or
                PR number. Ensure repositories are indexed for code results.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {groupedResults.map((group) => (
                <section key={group.key} aria-label={group.label}>
                  <div className="mb-1.5 flex items-center justify-between px-1">
                    <span className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
                      {group.label} ({group.items.length})
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {group.items.map((item) => {
                      const idx = actionIndexByKey.get(item.id) ?? -1;
                      const isActive = idx === selectedIndex;
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            if (idx >= 0) {
                              itemRefs.current[idx] = el;
                            }
                          }}
                          type="button"
                          onMouseEnter={() => {
                            if (idx >= 0) {
                              setSelectedIndex(idx);
                            }
                          }}
                          onClick={() =>
                            activateAction({
                              kind: "result",
                              key: item.id,
                              result: item,
                            })
                          }
                          className={`flex w-full flex-col gap-1.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                            isActive
                              ? "border-indigo-500/40 bg-indigo-500/10"
                              : "border-zinc-800/70 bg-zinc-900/40 hover:border-zinc-700 hover:bg-zinc-900/80"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <GroupIcon group={item.group} />
                              <span className="truncate text-sm font-semibold text-zinc-100">
                                {item.title}
                              </span>
                            </div>
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              {item.lineRange ? (
                                <StatusBadge variant="neutral">
                                  {item.lineRange}
                                </StatusBadge>
                              ) : null}
                              {item.statusLabel ? (
                                <StatusBadge
                                  variant={item.statusVariant ?? "neutral"}
                                >
                                  {item.statusLabel}
                                </StatusBadge>
                              ) : null}
                              <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                                {item.sourceTag}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
                            <span className="font-medium text-zinc-300">
                              {item.typeLabel}
                            </span>
                            <span className="text-zinc-600">·</span>
                            <span className="truncate font-mono text-zinc-400">
                              {item.locationLabel}
                            </span>
                            {item.projectOrRepo ? (
                              <>
                                <span className="text-zinc-600">·</span>
                                <span className="truncate text-zinc-400">
                                  {item.projectOrRepo}
                                </span>
                              </>
                            ) : null}
                          </div>

                          {item.snippet ? (
                            <p className="line-clamp-2 font-mono text-xs text-zinc-400">
                              {item.snippet}
                            </p>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>

        {/* Footer keyboard hints */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 bg-[#0b0e14] px-4 py-2 text-[11px] text-zinc-500">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                ↑↓
              </kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="inline-flex items-center gap-0.5 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                <CornerDownLeft className="h-2.5 w-2.5" />
                Enter
              </kbd>
              Open directly
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                Esc
              </kbd>
              Close
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onClose();
              navigate(
                query.trim()
                  ? `/search?q=${encodeURIComponent(query.trim())}`
                  : "/search",
              );
            }}
            className="font-medium text-indigo-400 hover:text-indigo-300"
          >
            Open Full Search Page →
          </button>
        </footer>
      </div>
    </div>
  );
}
