import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Search as SearchIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { ExperienceDetailModal } from "../components/experiences/ExperienceDetailModal";
import { ExperienceFormModal } from "../components/experiences/ExperienceFormModal";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import {
  EXPERIENCE_TYPE_OPTIONS,
  ExperienceTypeBadge,
  VerificationStatusBadge,
} from "../components/ui/ExperienceBadges";
import { PageHeader } from "../components/ui/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { useToast } from "../contexts/ToastContext";
import {
  deleteExperience,
  fetchProjects,
  searchExperiences,
  updateExperience,
} from "../services/api";
import type {
  Experience,
  ExperiencePayload,
  ExperienceType,
  Project,
} from "../types/api";

const PAGE_SIZE = 15;

export function SearchPage() {
  const { showToast } = useToast();

  const [query, setQuery] = useState("");
  const [experienceType, setExperienceType] = useState<ExperienceType | "">("");
  const [projectId, setProjectId] = useState("");
  const [technology, setTechnology] = useState("");

  const [projects, setProjects] = useState<Project[]>([]);
  const [results, setResults] = useState<Experience[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasSearched, setHasSearched] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [viewingExp, setViewingExp] = useState<Experience | null>(null);
  const [editingExp, setEditingExp] = useState<Experience | null>(null);
  const [deletingExp, setDeletingExp] = useState<Experience | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const executeSearch = useCallback(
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
        setResults(resp.items);
        setTotal(resp.total);
        setPage(resp.page);
        setHasSearched(
          Boolean(
            params.q.trim() || params.type || params.projId || params.tech.trim(),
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

  useEffect(() => {
    void fetchProjects(1, 100)
      .then((res) => setProjects(res.items))
      .catch(() => undefined);
    void executeSearch(1, { q: "", type: "", projId: "", tech: "" });
  }, [executeSearch]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void executeSearch(1, {
      q: query,
      type: experienceType,
      projId: projectId,
      tech: technology,
    });
  };

  const handleReset = () => {
    setQuery("");
    setExperienceType("");
    setProjectId("");
    setTechnology("");
    void executeSearch(1, { q: "", type: "", projId: "", tech: "" });
  };

  const handleSaveEdit = async (payload: ExperiencePayload) => {
    if (!editingExp) {
      return;
    }
    await updateExperience(editingExp.id, payload);
    showToast("Engineering experience updated.", "success");
    setEditingExp(null);
    await executeSearch(page, {
      q: query,
      type: experienceType,
      projId: projectId,
      tech: technology,
    });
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
      await executeSearch(page, {
        q: query,
        type: experienceType,
        projId: projectId,
        tech: technology,
      });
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
        description="Keyword search across your engineering experience titles, descriptions, problem context, technologies, and types."
        badge={<StatusBadge variant="info">SQLite Keyword Search</StatusBadge>}
      />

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
              placeholder="Search title, description, context, technologies, or type..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2.5 pl-10 pr-4 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="rounded-lg bg-indigo-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
          >
            {isLoading ? "Searching..." : "Search"}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3 text-xs text-zinc-500">
          <span>
            Scoped strictly to your account. Semantic / Hindsight recall is
            deferred to a later phase.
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

      <section className="space-y-3">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>
            {total} matching {total === 1 ? "experience" : "experiences"}
          </span>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-zinc-800/80 bg-[#10131a] p-8 text-sm text-zinc-400">
            Searching database...
          </div>
        ) : results.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-[#10131a] p-10 text-center">
            <p className="text-sm font-medium text-zinc-200">
              No matching engineering experiences found.
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Try different keywords, clear filters, or record new engineering
              experiences.
            </p>
          </div>
        ) : (
          <>
            <div className="space-y-3">
              {results.map((exp) => (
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
                      void executeSearch(Math.max(1, page - 1), {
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
                      void executeSearch(Math.min(totalPages, page + 1), {
                        q: query,
                        type: experienceType,
                        projId: projectId,
                        tech: technology,
                      })
                    }
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>

      <ExperienceDetailModal
        experience={viewingExp}
        onClose={() => setViewingExp(null)}
        onEdit={(exp) => setEditingExp(exp)}
        onDelete={(exp) => setDeletingExp(exp)}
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
