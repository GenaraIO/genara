import { hasMessage, resolveErrorText, translate, type MessageKey } from "@/i18n";
import type { ExportHistoryEntry, ExportLogLine, ExportStep } from "./api";

export const formatByteSize = (bytes: number | undefined): string | null => {
  if (!bytes) return null;
  const mb = bytes / 1024 / 1024;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
};

/** mm:ss, `null` while running; under a second reads `<00:01` — a column of zeroes looks broken. */
export function formatDuration(run: ExportHistoryEntry): string | null {
  if (!run.finishedAt) return null;
  const ms = Date.parse(run.finishedAt) - Date.parse(run.startedAt);
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return "<00:01";
  const seconds = Math.round(ms / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function describeArchive(run: ExportHistoryEntry): string {
  const label = translate("export", "destination.zip");
  if (run.status !== "succeeded") return label;
  if (run.archiveExpired) return translate("export", "destination.expired", { label });
  const size = formatByteSize(run.byteSize);
  return size ? `${label} · ${size}` : label;
}

export function describeActor(run: ExportHistoryEntry): string {
  if (run.actorTokenName) return translate("export", "actor.token", { name: run.actorTokenName });
  return translate("export", "actor.you");
}

export const isDownloadable = (run: ExportHistoryEntry): boolean =>
  run.status === "succeeded" && !run.archiveExpired;

const ARCHIVE_GONE = ["ERR_EXPORT_EXPIRED", "ERR_EXPORT_NOT_FOUND"];

export const archiveIsGone = (code: string | undefined): boolean =>
  code !== undefined && ARCHIVE_GONE.includes(code);

// A phase the catalog does not know yet is shown under its own name.
export const stepLabel = (phase: string): string =>
  hasMessage("export", `step.${phase}`) ? translate("export", `step.${phase}` as MessageKey<"export">) : phase;

export const formatStepDuration = (ms: number): string =>
  ms < 100 ? "<0.1 s" : `${(ms / 1000).toFixed(1)} s`;

export const shortPluginName = (id: string): string => id.replace(/^io\.genara\./, "");

export const FULL_LOG = "all";

export type TerminalTone = "heading" | "info" | "detail" | "warn" | "error" | "done" | "failed";

export interface TerminalLine {
  tone: TerminalTone;
  source: string;
  text: string;
}

const files = (count: number): string => translate("export", "log.files", { count });

// Untagged lines predate the phase tag: a failure names its step, a push is packaging, the rest generated.
export function phaseOf(line: ExportLogLine): string {
  if (line.phase) return line.phase;
  if (line.kind === "failed") return line.source;
  return line.kind === "pushed" || line.kind === "unchanged" || line.kind === "conflict"
    ? "package"
    : "generate";
}

// Older runs logged nothing for these steps, but the run kept the same facts.
function recordedFacts(phase: string, run: ExportHistoryEntry): ExportLogLine[] {
  if (phase === "contributions") {
    return Object.entries(run.pluginVersions ?? {}).map(([source, version]) => ({
      kind: "plugin",
      source,
      version,
    }));
  }
  if (phase === "package" && run.fileCount !== undefined && run.byteSize) {
    return [{ kind: "packed", files: run.fileCount, bytes: run.byteSize, checksum: run.checksum }];
  }
  return [];
}

export function stepLog(step: ExportStep, run: ExportHistoryEntry): ExportLogLine[] {
  const logged = (run.log ?? []).filter((line) => phaseOf(line) === step.phase);
  const lines = logged.length > 0 ? logged : recordedFacts(step.phase, run);
  if (step.status !== "failed" || lines.some((line) => line.kind === "failed")) return lines;
  return [...lines, { kind: "failed", source: step.phase, code: run.errorCode ?? "ERR_EXPORT_FAILED" }];
}

function wroteLines(line: Extract<ExportLogLine, { kind: "wrote" }>): TerminalLine[] {
  const more = line.files - line.paths.length;
  return [
    { tone: "info", source: shortPluginName(line.source), text: translate("export", "log.wrote", { files: files(line.files) }) },
    ...line.paths.map((path): TerminalLine => ({ tone: "detail", source: "", text: path })),
    ...(more > 0 ? [{ tone: "detail" as const, source: "", text: translate("export", "log.more", { count: more }) }] : []),
  ];
}

export function terminalLines(line: ExportLogLine): TerminalLine[] {
  switch (line.kind) {
    case "service":
      return [{ tone: "info", source: translate("export", "log.source.service"), text: line.name }];
    case "plugin":
      return [{ tone: "info", source: shortPluginName(line.source), text: translate("export", "log.enabled", { version: line.version }) }];
    case "wrote":
      return wroteLines(line);
    case "idle":
      return [{ tone: "warn", source: shortPluginName(line.source), text: translate("export", "log.idle") }];
    case "packed":
      return [
        {
          tone: "info",
          source: translate("export", "log.source.archive"),
          text: translate("export", "log.packed", { files: files(line.files), size: formatByteSize(line.bytes) ?? "0 KB" }),
        },
        ...(line.checksum
          ? [{ tone: "detail" as const, source: "", text: `sha256 ${line.checksum}` }]
          : []),
      ];
    case "pushed":
      return [
        { tone: "info", source: line.source, text: translate("export", "log.pushed", { files: files(line.files), ref: line.ref }) },
        { tone: "detail", source: "", text: translate("export", "log.commit", { sha: line.commit.slice(0, 7) }) },
        ...(line.pullRequest
          ? [{ tone: "detail" as const, source: "", text: translate("export", "log.pullRequest", { url: line.pullRequest }) }]
          : []),
      ];
    case "unchanged":
      return [{ tone: "info", source: line.source, text: translate("export", "log.unchanged", { ref: line.ref }) }];
    case "conflict":
      return [
        { tone: "warn", source: line.source, text: translate("export", "log.conflict", { path: line.path }) },
      ];
    case "skipped":
      return [
        {
          tone: "warn",
          source: shortPluginName(line.source),
          text: translate("export", "log.skipped", { plugins: line.missing.map(shortPluginName).join(", ") }),
        },
      ];
    case "resolved":
      return [
        {
          tone: "info",
          source: shortPluginName(line.source),
          text: translate("export", "log.resolved", {
            version: line.version,
            plugins: line.neededBy.map(shortPluginName).join(", "),
          }),
        },
      ];
    case "failed":
      return [
        {
          tone: "error",
          source: line.source.includes(".") ? shortPluginName(line.source) : stepLabel(line.source),
          text: resolveErrorText(line.code, undefined, "ERR_EXPORT_FAILED"),
        },
      ];
    default:
      return [];
  }
}

function stepEnd(step: ExportStep): TerminalLine {
  return step.status === "failed"
    ? { tone: "failed", source: "", text: translate("export", "log.failedAfter", { duration: formatStepDuration(step.ms) }) }
    : { tone: "done", source: "", text: translate("export", "log.finishedIn", { duration: formatStepDuration(step.ms) }) };
}

export const stepTerminal = (step: ExportStep, run: ExportHistoryEntry): TerminalLine[] => [
  ...stepLog(step, run).flatMap(terminalLines),
  stepEnd(step),
];

const warningCount = (run: ExportHistoryEntry): number =>
  (run.log ?? []).filter((line) => line.kind === "idle" || line.kind === "conflict" || line.kind === "skipped").length;

export function fullTerminal(run: ExportHistoryEntry): TerminalLine[] {
  const steps = run.steps ?? [];
  const phases = new Set(steps.map((step) => step.phase));
  const unplaced = (run.log ?? []).filter((line) => !phases.has(phaseOf(line)));
  const duration = formatDuration(run);
  const warnings = warningCount(run);
  return [
    ...steps.flatMap((step): TerminalLine[] => [
      { tone: "heading", source: "", text: stepLabel(step.phase) },
      ...stepTerminal(step, run),
    ]),
    ...unplaced.flatMap(terminalLines),
    {
      tone: run.status === "failed" ? "failed" : "done",
      source: "",
      text:
        translate("export", `log.status.${run.status}`) +
        (duration ? translate("export", "log.inDuration", { duration }) : "") +
        (warnings > 0 ? ` · ${translate("export", "log.warnings", { count: warnings })}` : ""),
    },
  ];
}

export const plainTerminal = (lines: TerminalLine[]): string =>
  lines.map((line) => (line.source ? `${line.source}  ${line.text}` : line.text)).join("\n");

/** The step a reader most likely opened the run for: the one that failed, else the last. */
export function initialStep(steps: ExportStep[]): string {
  const failedAt = steps.findIndex((step) => step.status === "failed");
  if (failedAt !== -1) return String(failedAt);
  return steps.length > 0 ? String(steps.length - 1) : FULL_LOG;
}
