import { AlertTriangle, FileText } from "lucide-react";

interface DiffPatchViewerProps {
  filename: string;
  patchPreview: string | null;
  patchRedactedReason: string | null;
}

interface ParsedDiffLine {
  kind: "hunk" | "add" | "del" | "context" | "meta";
  oldLine: number | null;
  newLine: number | null;
  prefix: string;
  content: string;
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

function parseUnifiedDiff(patch: string): ParsedDiffLine[] {
  const rawLines = patch.split("\n");
  const parsed: ParsedDiffLine[] = [];
  let oldCursor = 0;
  let newCursor = 0;
  let inHunk = false;

  for (const line of rawLines) {
    if (line.startsWith("@@")) {
      const match = HUNK_HEADER_RE.exec(line);
      if (match) {
        oldCursor = Number.parseInt(match[1], 10);
        newCursor = Number.parseInt(match[2], 10);
        inHunk = true;
      }
      parsed.push({
        kind: "hunk",
        oldLine: null,
        newLine: null,
        prefix: "",
        content: line,
      });
      continue;
    }

    if (line.startsWith("\\ No newline at end of file")) {
      parsed.push({
        kind: "meta",
        oldLine: null,
        newLine: null,
        prefix: " ",
        content: line,
      });
      continue;
    }

    if (!inHunk && (line.startsWith("---") || line.startsWith("+++"))) {
      parsed.push({
        kind: "meta",
        oldLine: null,
        newLine: null,
        prefix: " ",
        content: line,
      });
      continue;
    }

    if (line.startsWith("+")) {
      parsed.push({
        kind: "add",
        oldLine: null,
        newLine: inHunk ? newCursor++ : null,
        prefix: "+",
        content: line.slice(1),
      });
      continue;
    }

    if (line.startsWith("-")) {
      parsed.push({
        kind: "del",
        oldLine: inHunk ? oldCursor++ : null,
        newLine: null,
        prefix: "-",
        content: line.slice(1),
      });
      continue;
    }

    const stripped = line.startsWith(" ") ? line.slice(1) : line;
    parsed.push({
      kind: "context",
      oldLine: inHunk ? oldCursor++ : null,
      newLine: inHunk ? newCursor++ : null,
      prefix: " ",
      content: stripped,
    });
  }

  return parsed;
}

/**
 * Render a unified GitHub patch preview with clear visual separation between
 * added lines, removed lines, and hunk headers, without mutating content.
 */
export function DiffPatchViewer({
  filename,
  patchPreview,
  patchRedactedReason,
}: DiffPatchViewerProps) {
  if (patchRedactedReason) {
    return (
      <div
        role="status"
        className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <div className="space-y-1">
          <p className="font-semibold text-amber-100">
            Diff Redacted for Secret Protection
          </p>
          <p className="text-amber-200/90">{patchRedactedReason}</p>
        </div>
      </div>
    );
  }

  if (!patchPreview || !patchPreview.trim()) {
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-zinc-800/80 bg-zinc-950/60 p-4 text-xs text-zinc-400">
        <FileText className="h-4 w-4 shrink-0 text-zinc-500" />
        <span>
          No inline diff preview available for{" "}
          <span className="font-mono text-zinc-300">{filename}</span> (binary
          file, empty diff, or patch omitted by GitHub).
        </span>
      </div>
    );
  }

  const lines = parseUnifiedDiff(patchPreview);

  return (
    <div
      className="overflow-x-auto rounded-lg border border-zinc-800/80 bg-[#090b0f]"
      aria-label={`Diff viewer for ${filename}`}
    >
      <table className="w-full min-w-[460px] border-collapse font-mono text-[11px] leading-5">
        <tbody>
          {lines.map((line, index) => {
            if (line.kind === "hunk") {
              return (
                <tr
                  key={index}
                  className="border-y border-indigo-500/20 bg-indigo-500/10 text-indigo-300"
                >
                  <td
                    colSpan={3}
                    className="select-none px-3 py-1 font-mono text-[11px]"
                  >
                    {line.content}
                  </td>
                </tr>
              );
            }

            const rowClass =
              line.kind === "add"
                ? "bg-emerald-500/10 text-emerald-100"
                : line.kind === "del"
                  ? "bg-rose-500/10 text-rose-100"
                  : line.kind === "meta"
                    ? "bg-zinc-900/60 text-zinc-500 italic"
                    : "text-zinc-300 hover:bg-zinc-900/40";

            const markerClass =
              line.kind === "add"
                ? "text-emerald-400 font-semibold"
                : line.kind === "del"
                  ? "text-rose-400 font-semibold"
                  : "text-zinc-600";

            return (
              <tr key={index} className={rowClass}>
                <td className="w-10 select-none border-r border-zinc-800/60 px-2 text-right text-[10px] text-zinc-500">
                  {line.oldLine ?? ""}
                </td>
                <td className="w-10 select-none border-r border-zinc-800/60 px-2 text-right text-[10px] text-zinc-500">
                  {line.newLine ?? ""}
                </td>
                <td className="whitespace-pre px-2.5 py-0.5">
                  <span className={`mr-2 inline-block w-3 select-none ${markerClass}`}>
                    {line.prefix}
                  </span>
                  <span>{line.content}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
