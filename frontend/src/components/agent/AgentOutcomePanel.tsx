import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, Eye, Loader2, Save, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import type {
  AgentOutcomePayload,
  AgentRunResponse,
  Experience,
  Project,
  RecordedOutcomeStatus,
} from "../../types/api";
import {
  ExperienceTypeBadge,
  HindsightSyncBadge,
  VerificationStatusBadge,
} from "../ui/ExperienceBadges";
import { OutcomeStatusBadge } from "./AgentAnalysisView";

const OUTCOME_OPTIONS: Array<{
  value: RecordedOutcomeStatus;
  label: string;
  hint: string;
}> = [
  {
    value: "accepted",
    label: "Accepted",
    hint: "Adopted (remains Unverified until tested).",
  },
  {
    value: "modified",
    label: "Modified",
    hint: "Adapted recommendation before applying.",
  },
  {
    value: "rejected",
    label: "Rejected",
    hint: "Chose a different approach instead.",
  },
  {
    value: "successfully_tested",
    label: "Successfully Tested",
    hint: "Marks saved/linked experience Verified.",
  },
];

interface AgentOutcomePanelProps {
  run: AgentRunResponse;
  projects: Project[];
  isSubmitting: boolean;
  errorMessage: string | null;
  onSubmitOutcome: (payload: AgentOutcomePayload) => Promise<void>;
  onInspectExperience: (experience: Experience) => void;
}

export function AgentOutcomePanel({
  run,
  projects,
  isSubmitting,
  errorMessage,
  onSubmitOutcome,
  onInspectExperience,
}: AgentOutcomePanelProps) {
  const initialStatus: RecordedOutcomeStatus =
    run.outcome_status === "pending" ? "accepted" : run.outcome_status;

  const [outcomeStatus, setOutcomeStatus] =
    useState<RecordedOutcomeStatus>(initialStatus);
  const [outcomeNotes, setOutcomeNotes] = useState(run.outcome_notes ?? "");
  const [saveToMemory, setSaveToMemory] = useState(
    Boolean(run.project_id || projects.length > 0 || run.outcome_experience_id),
  );
  const [memoryTargetMode, setMemoryTargetMode] = useState<"new" | "update">(
    run.outcome_experience_id ? "update" : "new",
  );
  const [selectedProjectId, setSelectedProjectId] = useState(
    run.project_id ?? projects[0]?.id ?? "",
  );
  const [targetExperienceId, setTargetExperienceId] = useState(
    run.outcome_experience_id ?? run.recalled_experiences[0]?.experience.id ?? "",
  );
  const [experienceTitle, setExperienceTitle] = useState("");

  useEffect(() => {
    setOutcomeStatus(
      run.outcome_status === "pending" ? "accepted" : run.outcome_status,
    );
    setOutcomeNotes(run.outcome_notes ?? "");
    const hasUpdateTarget = Boolean(
      run.outcome_experience_id || run.recalled_experiences.length > 0,
    );
    setMemoryTargetMode(run.outcome_experience_id ? "update" : "new");
    setSelectedProjectId(run.project_id ?? projects[0]?.id ?? "");
    setTargetExperienceId(
      run.outcome_experience_id ??
        run.recalled_experiences[0]?.experience.id ??
        "",
    );
    setExperienceTitle("");
    setSaveToMemory(
      Boolean(run.project_id || projects.length > 0 || hasUpdateTarget),
    );
  }, [run, projects]);

  const updatableExperiences: Experience[] = [];
  const seenIds = new Set<string>();
  if (run.outcome_experience) {
    seenIds.add(run.outcome_experience.id);
    updatableExperiences.push(run.outcome_experience);
  }
  for (const item of run.recalled_experiences) {
    if (!seenIds.has(item.experience.id)) {
      seenIds.add(item.experience.id);
      updatableExperiences.push(item.experience);
    }
  }

  const canSaveNew = Boolean(selectedProjectId);
  const canUpdateExisting =
    updatableExperiences.length > 0 && Boolean(targetExperienceId);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const shouldUpdateExisting =
      saveToMemory && memoryTargetMode === "update" && canUpdateExisting;
    const payload: AgentOutcomePayload = {
      outcome_status: outcomeStatus,
      outcome_notes: outcomeNotes.trim() || null,
      save_to_memory: saveToMemory,
      project_id:
        saveToMemory && !shouldUpdateExisting ? selectedProjectId || null : null,
      target_experience_id: shouldUpdateExisting ? targetExperienceId : null,
      experience_title:
        saveToMemory && !shouldUpdateExisting && experienceTitle.trim()
          ? experienceTitle.trim()
          : null,
    };
    await onSubmitOutcome(payload);
  };

  return (
    <section
      aria-label="Developer Decision and Outcome"
      className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <div>
          <h2 className="text-xs font-semibold tracking-wider text-zinc-200 uppercase">
            Developer Decision &amp; Outcome
          </h2>
          <p className="mt-1 text-[11px] text-zinc-400">
            Only <span className="font-semibold text-emerald-300">Successfully Tested</span>{" "}
            marks an engineering memory as Verified.
          </p>
        </div>
        <OutcomeStatusBadge status={run.outcome_status} />
      </div>

      {run.outcome_experience ? (
        <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                Saved Memory
              </div>
              <p className="truncate text-xs font-medium text-zinc-100">
                {run.outcome_experience.title}
              </p>
              <div className="flex flex-wrap items-center gap-1">
                <ExperienceTypeBadge
                  type={run.outcome_experience.experience_type}
                />
                <VerificationStatusBadge
                  status={run.outcome_experience.verification_status}
                />
                <HindsightSyncBadge
                  status={run.outcome_experience.hindsight_sync_status}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => onInspectExperience(run.outcome_experience!)}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <Eye className="h-3 w-3" />
              Inspect
            </button>
          </div>
          {run.outcome_experience.hindsight_sync_error ? (
            <p className="mt-1.5 text-[11px] text-rose-300">
              Sync note: {run.outcome_experience.hindsight_sync_error}
            </p>
          ) : null}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="mt-3.5 space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {OUTCOME_OPTIONS.map((option) => {
            const active = outcomeStatus === option.value;
            const isTestedOption = option.value === "successfully_tested";
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => setOutcomeStatus(option.value)}
                className={`rounded-lg border p-2.5 text-left transition-colors ${
                  active
                    ? isTestedOption
                      ? "border-emerald-500/60 bg-emerald-500/15 text-zinc-100"
                      : "border-indigo-500/60 bg-indigo-500/15 text-zinc-100"
                    : "border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 text-xs font-semibold">
                  <span>{option.label}</span>
                  {isTestedOption ? (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : null}
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
                  {option.hint}
                </p>
              </button>
            );
          })}
        </div>

        <div className="space-y-1">
          <label
            htmlFor="agent-outcome-notes"
            className="block text-[11px] font-medium text-zinc-300"
          >
            Decision Notes (Optional)
          </label>
          <textarea
            id="agent-outcome-notes"
            rows={2}
            value={outcomeNotes}
            onChange={(e) => setOutcomeNotes(e.target.value)}
            placeholder="Note test verification results, edits made, or rejection reason..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="space-y-2.5 rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-3">
          <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-zinc-200">
            <input
              type="checkbox"
              checked={saveToMemory}
              onChange={(e) => setSaveToMemory(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-indigo-500"
            />
            Save outcome to Engineering Memories (synced with Hindsight)
          </label>

          {saveToMemory ? (
            <div className="space-y-2 pt-0.5">
              {updatableExperiences.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMemoryTargetMode("new")}
                    className={`rounded border px-2 py-1 text-[11px] font-medium ${
                      memoryTargetMode === "new"
                        ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-200"
                        : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    New Memory
                  </button>
                  <button
                    type="button"
                    onClick={() => setMemoryTargetMode("update")}
                    className={`rounded border px-2 py-1 text-[11px] font-medium ${
                      memoryTargetMode === "update"
                        ? "border-indigo-500/50 bg-indigo-500/15 text-indigo-200"
                        : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    Update Existing
                  </button>
                </div>
              ) : null}

              {memoryTargetMode === "update" && updatableExperiences.length > 0 ? (
                <div className="space-y-1">
                  <label
                    htmlFor="agent-outcome-target-exp"
                    className="block text-[11px] font-medium text-zinc-400"
                  >
                    Target Engineering Experience
                  </label>
                  <select
                    id="agent-outcome-target-exp"
                    value={targetExperienceId}
                    onChange={(e) => setTargetExperienceId(e.target.value)}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                  >
                    {updatableExperiences.map((exp) => (
                      <option key={exp.id} value={exp.id}>
                        {exp.title} ({exp.project_name} · {exp.verification_status})
                      </option>
                    ))}
                  </select>
                </div>
              ) : projects.length === 0 ? (
                <div className="text-[11px] text-amber-300">
                  No projects available.{" "}
                  <Link
                    to="/projects"
                    className="underline hover:text-amber-200"
                  >
                    Create a project
                  </Link>{" "}
                  or uncheck memory preservation.
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="agent-outcome-project"
                      className="block text-[11px] font-medium text-zinc-400"
                    >
                      Target Project
                    </label>
                    <select
                      id="agent-outcome-project"
                      value={selectedProjectId}
                      onChange={(e) => setSelectedProjectId(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-indigo-500 focus:outline-none"
                    >
                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="agent-outcome-title"
                      className="block text-[11px] font-medium text-zinc-400"
                    >
                      Memory Title (Optional)
                    </label>
                    <input
                      id="agent-outcome-title"
                      type="text"
                      value={experienceTitle}
                      onChange={(e) => setExperienceTitle(e.target.value)}
                      placeholder="Auto-generated if left blank"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {errorMessage ? (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {errorMessage}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={
            isSubmitting ||
            (saveToMemory &&
              memoryTargetMode === "new" &&
              !canSaveNew) ||
            (saveToMemory &&
              memoryTargetMode === "update" &&
              !canUpdateExisting)
          }
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSubmitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {isSubmitting
            ? "Saving Outcome..."
            : run.outcome_status === "pending"
              ? "Record Outcome"
              : "Update Outcome"}
        </button>
      </form>
    </section>
  );
}
