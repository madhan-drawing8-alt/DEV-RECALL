import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  BrainCircuit,
  Code2,
  FolderGit2,
  GitBranch,
  Search as SearchIcon,
} from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { ExperienceDetailModal } from "../components/experiences/ExperienceDetailModal";
import { ExperienceFormModal } from "../components/experiences/ExperienceFormModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import {
  EXPERIENCE_TYPE_OPTIONS,
  ExperienceTypeBadge,
  HindsightSyncBadge,
  VerificationStatusBadge,
} from "../components/ui/ExperienceBadges";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useToast } from "../contexts/ToastContext";
import {
  deleteExperience,
  fetchProjects,
  recallExperiences,
  searchExperiences,
  searchIndexedCode,
  syncExperience,
  updateExperience,
} from "../services/api";
import type {
  CodeSearchHit,
  Experience,
  ExperiencePayload,
  ExperienceType,
  Project,
  RecallBudget,
  RecalledExperienceItem,
} from "../types/api";

type SearchMode = "keyword" | "semantic" | "code";

const PAGE_SIZE = 15;

export function SearchPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const initialModeParam = searchParams.get("mode");
  const initialProjectParam = searchParams.get("projectId") ?? "";
  const initialMode: SearchMode =
    initialModeParam === "semantic" || initialModeParam === "code"
      ? initialModeParam
      : "keyword";

  const [mode, setMode] = useState<SearchMode>(initialMode);
  const [query, setQuery] = useState("");
  const [experienceType, setExperienceType] = useState<ExperienceType | "">("");
  const [projectId, setProjectId] = useState(initialProjectParam);
  const [technology, setTechnology] = useState("");
  const [codeLanguage, setCodeLanguage] = useState("");
  const [recallBudget, setRecallBudget] = useState<RecallBudget>("low");

  const [projects, setProjects] = useState<Project[]>([]);
  const [keywordResults, setKeywordResults] = useState<Experience[]>([]);
  const [recallResults, setRecallResults] = useState<RecalledExperienceItem[]>(
    [],
  );
  const [codeResults, setCodeResults] = useState<CodeSearchHit[]>([]);
  const [recallStatus, setRecallStatus] = useState<
    "idle" | "ok" | "disabled" | "unavailable"
  >("idle");
  const [recallError, setRecallError] = useState<string | null>(null);

  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasSearched, setHasSearched] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [viewingExp, setViewingExp] = useState<Experience | null>(null);
  const [editingExp, setEditingExp] = useState<Experience | null>(null);
  const [deletingExp, setDeletingExp] = useState<Experience | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const executeKeywordSearch = useCallback(
    async (
      targetPage: number,
      params: {
        q: string;
        type: ExperienceType | "";
        projId: string;
        tech: string;
      },
    ) => {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const resp = await searchExperiences({
          query: params.q,
          experienceType: params.type,
          projectId: params.projId || undefined,
          technology: params.tech,
          page: targetPage,
          pageSize: PAGE_SIZE,
        });
        setKeywordResults(resp.items);
        setTotal(resp.total);
        setPage(resp.page);
        setHasSearched(
          Boolean(
            params.q.trim() ||
              params.type ||
              params.projId ||
              params.tech.trim(),
          ),
        );
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : "Search request failed.",
        );
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  const executeSemanticRecall = useCallback(
    async (params: {
      q: string;
      type: ExperienceType | "";
      projId: string;
      tech: string;
      budget: RecallBudget;
    }) => {
      const trimmed = params.q.trim();
      if (!trimmed) {
        setRecallResults([]);
        setTotal(0);
        setRecallStatus("idle");
        setRecallError(null);
        setIsLoading(false);
        setHasSearched(false);
        return;
      }

      setIsLoading(true);
      setErrorMessage(null);
      setRecallError(null);
      try {
        const resp = await recallExperiences({
          query: trimmed,
          experienceType: params.type,
          projectId: params.projId || undefined,
          technology: params.tech,
          budget: params.budget,
          limit: PAGE_SIZE,
        });
        setRecallResults(resp.items);
        setTotal(resp.total);
        setRecallStatus(resp.hindsight_status);
        setRecallError(resp.error);
        setHasSearched(true);
      } catch (error) {
        setRecallResults([]);
        setTotal(0);
        setRecallStatus("unavailable");
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Semantic recall request failed.",
        );
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  const executeCodeSearch = useCallback(
    async (params: { q: string; projId: string; lang: string }) => {
      const trimmed = params.q.trim();
      if (!trimmed) {
        setCodeResults([]);
        setTotal(0);
        setHasSearched(false);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setErrorMessage(null);
      try {
        const resp = await searchIndexedCode({
          q: trimmed,
          projectId: params.projId || undefined,
          language: params.lang || undefined,
          limit: 25,
        });
        setCodeResults(resp.items);
        setTotal(resp.total);
        setHasSearched(true);
      } catch (error) {
        setCodeResults([]);
        setTotal(0);
        setErrorMessage(
          error instanceof Error ? error.message : "Code search request failed.",
        );
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void fetchProjects(1, 100)
      .then((res) => setProjects(res.items))
      .catch(() => undefined);
    if (initialMode === "keyword") {
      void executeKeywordSearch(1, {
        q: "",
        type: "",
        projId: initialProjectParam,
        tech: "",
      });
    } else {
      setIsLoading(false);
    }
  }, [executeKeywordSearch, initialMode, initialProjectParam]);

  const handleModeSwitch = (nextMode: SearchMode) => {
    if (nextMode === mode) {
      return;
    }
    setMode(nextMode);
    setErrorMessage(null);
    setRecallError(null);

    if (nextMode === "keyword") {
      void executeKeywordSearch(1, {
        q: query,
        type: experienceType,
        projId: projectId,
        tech: technology,
      });
    } else if (nextMode === "semantic") {
      if (query.trim()) {
        void executeSemanticRecall({
          q: query,
          type: experienceType,
          projId: projectId,
          tech: technology,
          budget: recallBudget,
        });
      } else {
        setRecallResults([]);
        setTotal(0);
        setRecallStatus("idle");
        setHasSearched(false);
        setIsLoading(false);
      }
    } else if (query.trim()) {
      void executeCodeSearch({
        q: query,
        projId: projectId,
        lang: codeLanguage,
      });
    } else {
      setCodeResults([]);
      setTotal(0);
      setHasSearched(false);
      setIsLoading(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "keyword") {
      void executeKeywordSearch(1, {
        q: query,
        type: experienceType,
        projId: projectId,
        tech: technology,
      });
      return;
    }

    if (mode === "code") {
      if (!query.trim()) {
        setErrorMessage("Enter a symbol name, file path, or code term to search.");
        return;
      }
      void executeCodeSearch({
        q: query,
        projId: projectId,
        lang: codeLanguage,
      });
      return;
    }

    if (!query.trim()) {
      setErrorMessage("Enter a problem description or query for semantic recall.");
      return;
    }
    void executeSemanticRecall({
      q: query,
      type: experienceType,
      projId: projectId,
      tech: technology,
      budget: recallBudget,
    });
  };

  const handleReset = () => {
    setQuery("");
    setExperienceType("");
    setProjectId("");
    setTechnology("");
    setCodeLanguage("");
    setErrorMessage(null);
    setRecallError(null);
    if (mode === "keyword") {
      void executeKeywordSearch(1, { q: "", type: "", projId: "", tech: "" });
    } else if (mode === "semantic") {
      setRecallResults([]);
      setTotal(0);
      setRecallStatus("idle");
      setHasSearched(false);
    } else {
      setCodeResults([]);
      setTotal(0);
      setHasSearched(false);
    }
  };

  const refreshActiveView = async () => {
    if (mode === "keyword") {
      await executeKeywordSearch(page, {
        q: query,
        type: experienceType,
        projId: projectId,
        tech: technology,
      });
    } else if (mode === "semantic" && query.trim()) {
      await executeSemanticRecall({
        q: query,
        type: experienceType,
        projId: projectId,
        tech: technology,
        budget: recallBudget,
      });
    } else if (mode === "code" && query.trim()) {
      await executeCodeSearch({
        q: query,
        projId: projectId,
        lang: codeLanguage,
      });
    }
  };

  const handleSaveEdit = async (payload: ExperiencePayload) => {
    if (!editingExp) {
      return;
    }
    await updateExperience(editingExp.id, payload);
    showToast("Engineering experience updated.", "success");
    setEditingExp(null);
    await refreshActiveView();
  };

  const handleRetrySync = async (exp: Experience) => {
    setSyncingId(exp.id);
    try {
      const updated = await syncExperience(exp.id);
      if (viewingExp?.id === updated.id) {
        setViewingExp(updated);
      }
      showToast(
        updated.hindsight_sync_status === "synced"
          ? "Synced experience to Hindsight."
          : updated.hindsight_sync_error || "Hindsight sync failed.",
        updated.hindsight_sync_status === "synced" ? "success" : "error",
      );
      await refreshActiveView();
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to retry sync.",
        "error",
      );
    } finally {
      setSyncingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deletingExp) {
      return;
    }
    setIsDeleting(true);
    try {
      await deleteExperience(deletingExp.id);
      showToast("Engineering experience deleted.", "success");
      setDeletingExp(null);
      await refreshActiveView();
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "Failed to delete experience.",
        "error",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Search"
        description="Search engineering experiences via SQLite keyword search, Hindsight semantic recall, or SQLite FTS5 repository code search."
        badge={
          <StatusBadge variant="info">
            {mode === "keyword"
              ? "SQLite Keyword Search"
              : mode === "semantic"
                ? "Hindsight Semantic Recall"
                : "SQLite FTS5 Code Search"}
          </StatusBadge>
        }
      />

      <div
        role="tablist"
        aria-label="Search mode"
        className="inline-flex flex-wrap rounded-xl border border-zinc-800/80 bg-[#0c0f15] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "keyword"}
          onClick={() => handleModeSwitch("keyword")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            mode === "keyword"
              ? "bg-zinc-800 text-zinc-100"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <SearchIcon className="h-3.5 w-3.5" />
          Keyword Search
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "semantic"}
          onClick={() => handleModeSwitch("semantic")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            mode === "semantic"
              ? "bg-indigo-600 text-white"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <BrainCircuit className="h-3.5 w-3.5" />
          Semantic Recall
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "code"}
          onClick={() => handleModeSwitch("code")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            mode === "code"
              ? "bg-emerald-600 text-white"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Code2 className="h-3.5 w-3.5" />
          Code Index
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-zinc-800/80 bg-[#10131a] p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              id="search-query"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                mode === "keyword"
                  ? "Search title, description, context, technologies, or type..."
                  : mode === "semantic"
                    ? "Describe the problem or context you want to recall from Hindsight..."
                    : "Search indexed symbols, function names, file paths, or source snippets..."
              }
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2.5 pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
          >
            {isLoading
              ? mode === "keyword"
                ? "Searching..."
                : mode === "semantic"
                  ? "Recalling..."
                  : "Searching Code..."
              : mode === "keyword"
                ? "Search"
                : mode === "semantic"
                  ? "Recall"
                  : "Search Code"}
          </button>
        </div>

        <div
          className={`grid gap-3 ${
            mode === "semantic"
              ? "sm:grid-cols-4"
              : mode === "code"
                ? "sm:grid-cols-2"
                : "sm:grid-cols-3"
          }`}
        >
          {mode !== "code" ? (
            <div className="space-y-1">
              <label
                htmlFor="search-type"
                className="block text-xs text-zinc-400"
              >
                Experience Type
              </label>
              <select
                id="search-type"
                value={experienceType}
                onChange={(e) =>
                  setExperienceType(e.target.value as ExperienceType | "")
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">All Types</option>
                {EXPERIENCE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="space-y-1">
            <label
              htmlFor="search-project"
              className="block text-xs text-zinc-400"
            >
              Project
            </label>
            <select
              id="search-project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">All Projects</option>
              {projects.map((proj) => (
                <option key={proj.id} value={proj.id}>
                  {proj.name}
                </option>
              ))}
            </select>
          </div>

          {mode === "code" ? (
            <div className="space-y-1">
              <label
                htmlFor="search-code-lang"
                className="block text-xs text-zinc-400"
              >
                Language
              </label>
              <input
                id="search-code-lang"
                type="text"
                value={codeLanguage}
                onChange={(e) => setCodeLanguage(e.target.value)}
                placeholder="e.g. python, typescript, markdown"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          ) : (
            <div className="space-y-1">
              <label
                htmlFor="search-tech"
                className="block text-xs text-zinc-400"
              >
                Technology
              </label>
              <input
                id="search-tech"
                type="text"
                value={technology}
                onChange={(e) => setTechnology(e.target.value)}
                placeholder="e.g. FastAPI, SQLite"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          )}

          {mode === "semantic" ? (
            <div className="space-y-1">
              <label
                htmlFor="recall-budget"
                className="block text-xs text-zinc-400"
              >
                Recall Depth
              </label>
              <select
                id="recall-budget"
                value={recallBudget}
                onChange={(e) => setRecallBudget(e.target.value as RecallBudget)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="low">Low (Fast)</option>
                <option value="mid">Medium</option>
                <option value="high">High (Deep)</option>
              </select>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3 text-xs text-zinc-500">
          <span>
            {mode === "keyword"
              ? "SQLite keyword search scoped strictly to your account."
              : mode === "semantic"
                ? "Hindsight semantic recall returns matching memories hydrated from your SQLite records (no AI-generated summaries)."
                : "SQLite FTS5 full-text search across indexed source-code chunks in your linked repositories (secrets, lockfiles, and binaries excluded)."}
          </span>
          {hasSearched ? (
            <button
              type="button"
              onClick={handleReset}
              className="text-indigo-400 hover:text-indigo-300"
            >
              Reset search
            </button>
          ) : null}
        </div>
      </form>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          {errorMessage}
        </div>
      ) : null}

      {mode === "semantic" &&
      (recallStatus === "unavailable" || recallStatus === "disabled") ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-medium">
                {recallStatus === "disabled"
                  ? "Hindsight semantic recall is currently disabled."
                  : "Hindsight semantic recall is temporarily unavailable."}
              </p>
              <p className="mt-1 text-xs opacity-90">
                {recallError ||
                  "Use SQLite Keyword Search to query your engineering experiences."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleModeSwitch("keyword")}
            className="shrink-0 self-start rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/25 sm:self-auto"
          >
            Switch to Keyword Search
          </button>
        </div>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>
            {mode === "semantic" && recallStatus === "idle"
              ? "Enter a query to run Hindsight semantic recall."
              : mode === "code" && !hasSearched
                ? "Enter a symbol name, path, or code keyword to search indexed files."
                : mode === "code"
                  ? `${total} matching code ${total === 1 ? "chunk" : "chunks"}`
                  : `${total} matching ${total === 1 ? "experience" : "experiences"}`}
          </span>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
            {mode === "keyword"
              ? "Searching SQLite database..."
              : mode === "semantic"
                ? "Querying Hindsight semantic memory..."
                : "Searching SQLite FTS5 code index..."}
          </div>
        ) : mode === "code" ? (
          !hasSearched ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-emerald-400">
                <Code2 className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-zinc-200">
                Indexed Repository Code Search
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400">
                Search indexed functions, classes, components, file paths, and
                implementation blocks stored in SQLite FTS5. Index a project on
                its Project Detail page first if no chunks appear.
              </p>
            </div>
          ) : codeResults.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
              <p className="text-sm font-medium text-zinc-200">
                No indexed code chunks matched this query.
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Ensure the linked project repository has been indexed and try
                broader symbol or keyword terms.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {codeResults.map((hit) => (
                <article
                  key={hit.chunk_id}
                  className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 transition-colors hover:border-zinc-700/80"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="break-all font-mono text-sm font-medium text-indigo-300">
                          {hit.file_path}
                        </span>
                        <StatusBadge variant="neutral">
                          L{hit.start_line}–L{hit.end_line}
                        </StatusBadge>
                        {hit.symbol_name ? (
                          <StatusBadge variant="info">
                            {hit.chunk_type}: {hit.symbol_name}
                          </StatusBadge>
                        ) : null}
                        {hit.language ? (
                          <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                            {hit.language}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                        <Link
                          to={`/projects/${hit.project_id}`}
                          className="text-zinc-300 hover:text-zinc-100"
                        >
                          {hit.project_name}
                        </Link>
                        <span>·</span>
                        <span className="font-mono">{hit.repository_full_name}</span>
                        <span className="inline-flex items-center gap-1 font-mono text-zinc-500">
                          <GitBranch className="h-3 w-3" />
                          {hit.branch}
                        </span>
                      </div>
                    </div>

                    <Link
                      to={`/projects/${hit.project_id}/repository`}
                      className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      <FolderGit2 className="h-3.5 w-3.5" />
                      Explore Repo
                    </Link>
                  </div>

                  <pre className="mt-3 max-h-64 overflow-auto rounded-lg border border-zinc-800/80 bg-[#0b0e14] p-3 font-mono text-xs leading-relaxed text-zinc-200">
                    <code>{hit.content}</code>
                  </pre>
                </article>
              ))}
            </div>
          )
        ) : mode === "keyword" ? (
          keywordResults.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
              <p className="text-sm font-medium text-zinc-200">
                No matching engineering experiences found.
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Try different keywords, clear filters, or try Semantic Recall.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {keywordResults.map((exp) => (
                  <article
                    key={exp.id}
                    className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 transition-colors hover:border-zinc-700/80"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <ExperienceTypeBadge type={exp.experience_type} />
                          <VerificationStatusBadge
                            status={exp.verification_status}
                          />
                          <HindsightSyncBadge
                            status={exp.hindsight_sync_status}
                          />
                          <Link
                            to={`/projects/${exp.project_id}`}
                            className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                          >
                            {exp.project_name}
                          </Link>
                        </div>

                        <button
                          type="button"
                          onClick={() => setViewingExp(exp)}
                          className="text-left text-base font-medium text-zinc-100 hover:text-indigo-300"
                        >
                          {exp.title}
                        </button>

                        <p className="line-clamp-2 text-sm text-zinc-400">
                          {exp.description}
                        </p>

                        {exp.technologies.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {exp.technologies.map((tech) => (
                              <span
                                key={tech}
                                className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                              >
                                {tech}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => setViewingExp(exp)}
                        className="shrink-0 self-start rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                      >
                        View Details
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {totalPages > 1 ? (
                <div className="flex items-center justify-between border-t border-zinc-800/80 pt-4 text-xs text-zinc-400">
                  <span>
                    Page {page} of {totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() =>
                        void executeKeywordSearch(Math.max(1, page - 1), {
                          q: query,
                          type: experienceType,
                          projId: projectId,
                          tech: technology,
                        })
                      }
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() =>
                        void executeKeywordSearch(
                          Math.min(totalPages, page + 1),
                          {
                            q: query,
                            type: experienceType,
                            projId: projectId,
                            tech: technology,
                          },
                        )
                      }
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )
        ) : recallStatus === "idle" ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-indigo-400">
              <BrainCircuit className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-medium text-zinc-200">
              Hindsight Semantic Recall
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400">
              Describe a bug, architectural constraint, or technology question to
              recall related synced engineering experiences from your projects.
            </p>
          </div>
        ) : recallResults.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
            <p className="text-sm font-medium text-zinc-200">
              No recalled engineering experiences matched this query.
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Ensure experiences are synced to Hindsight or adjust your query and
              filters.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {recallResults.map((item) => {
              const exp = item.experience;
              return (
                <article
                  key={exp.id}
                  className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-5 transition-colors hover:border-zinc-700/80"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <ExperienceTypeBadge type={exp.experience_type} />
                        <VerificationStatusBadge
                          status={exp.verification_status}
                        />
                        <Link
                          to={`/projects/${exp.project_id}`}
                          className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                        >
                          {exp.project_name}
                        </Link>
                        {item.score !== null ? (
                          <StatusBadge variant="info">
                            Relevance: {item.score.toFixed(2)}
                          </StatusBadge>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => setViewingExp(exp)}
                        className="text-left text-base font-medium text-zinc-100 hover:text-indigo-300"
                      >
                        {exp.title}
                      </button>

                      <p className="line-clamp-2 text-sm text-zinc-300">
                        {exp.description}
                      </p>

                      {item.matched_text ? (
                        <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-400">
                          <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">
                            Matched memory snippet:{" "}
                          </span>
                          <span className="line-clamp-2 inline">
                            {item.matched_text}
                          </span>
                        </div>
                      ) : null}

                      {exp.technologies.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {exp.technologies.map((tech) => (
                            <span
                              key={tech}
                              className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                            >
                              {tech}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => setViewingExp(exp)}
                      className="shrink-0 self-start rounded-lg border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      View Details
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ExperienceDetailModal
        experience={viewingExp}
        isSyncing={viewingExp !== null && syncingId === viewingExp.id}
        onClose={() => setViewingExp(null)}
        onEdit={(exp) => setEditingExp(exp)}
        onDelete={(exp) => setDeletingExp(exp)}
        onRetrySync={(exp) => void handleRetrySync(exp)}
      />

      <ExperienceFormModal
        open={editingExp !== null}
        projects={projects}
        initialExperience={editingExp}
        onClose={() => setEditingExp(null)}
        onSubmit={handleSaveEdit}
      />

      <ConfirmDialog
        open={deletingExp !== null}
        title="Delete Engineering Experience"
        description={
          deletingExp
            ? `Delete "${deletingExp.title}"? This action cannot be undone.`
            : ""
        }
        confirmLabel="Delete Experience"
        isSubmitting={isDeleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeletingExp(null)}
      />
    </div>
  );
}
