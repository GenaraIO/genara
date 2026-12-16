import type { ProjectSpecification } from '@genara-io/model';
import { z } from 'zod';
import type { PluginManifestV2 } from '@genara-io/plugin-sdk';
import type { ProgramBundle } from './load-bundle';

// The contract between code-generator-service (host) and plugin-runner; both import it from here.
export const JOB_STREAM = 'PLUGIN_JOBS';
export const JOB_CONSUMER = 'plugin-runner';
export const JOB_SUBJECT = 'plugin.job.render';
export const RESULT_STREAM = 'PLUGIN_RESULTS';
export const resultSubject = (key: string): string => `plugin.result.${key}`;

/** A render takes one spec; a transition takes the step from `before` to the spec (appended files only). */
export type JobKind = 'render' | 'transition';

// The only two objects a job's credential reaches: its bundle to read, its tree to write.
export const bundleObject = (kind: JobKind, key: string): string => `bundles/${kind}/${key}.json`;
export const treeObject = (kind: JobKind, key: string): string => `trees/${kind}/${key}.json`;

/** Short-lived S3 credentials for exactly bundleObject (read) and treeObject (write) of one job. */
export type ObjectAccess = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  expiresAt: string;
};

export type JobRequest = { key: string; kind: JobKind; access: ObjectAccess };

// `artifactId` is the registry pin <namespaceId>/<name>; the manifest id stays the path.
type JobPlugins = { plugins: { manifest: PluginManifestV2; bundle: ProgramBundle; artifactId?: string }[] };

/** What the host uploads before it queues a job: the spec(s) and the pinned plugin bundles, never run by the host. */
export type JobInput =
  | ({ kind: 'render'; specData: ProjectSpecification; serviceIds?: string[] } & JobPlugins)
  | ({ kind: 'transition'; before: ProjectSpecification | null; specData: ProjectSpecification; serviceIds?: string[] } & JobPlugins);

// How a job ended when it did not finish: the store refused it, or the child did; the child's stderr is never carried.
export type JobFailure =
  | 'timeout'
  | 'credentials expired'
  | 'bundle missing'
  | 'store refused'
  | `crashed (exit ${number})`
  | `crashed (signal ${string})`
  | `invalid output (${string})`;

/** What each plugin said through ctx.log, by plugin id; it goes to the caller only, never into a service log. */
export type PluginLogs = Record<string, string[]>;

// errors carries the kernel's "<pluginId>: <reason>" lines; failed marks a run the runner itself could not finish.
export type JobOutput = {
  ordered: string[];
  serviceIds: string[];
  /** The tree a render made (with .genara/spec.json), or the files a transition appends. */
  files: Record<string, string>;
  /** Which plugin wrote each file. */
  writers: Record<string, string>;
  errors: string[];
  failed?: JobFailure;
  logs?: PluginLogs;
  /** The end of the child's stderr, kept only when the child did not finish. */
  stderr?: string;
};

/** The event a job ends with: how it ended, its errors and what the plugins logged; the files stay in the bucket. */
export type JobResult = { key: string; kind: JobKind; failed?: JobFailure; errors: string[]; logs: PluginLogs; stderr?: string };

export const MAX_LOG_LINE_CHARS = 2_000;
export const MAX_LOG_CHARS_PER_PLUGIN: number = 32 * 1024;
export const MAX_LOG_CHARS_PER_JOB: number = 256 * 1024;

/** Caps logs per line, per plugin and per job so a chatty plugin cannot swell the result message past NATS' limit. */
export function capLogs(logs: PluginLogs): PluginLogs {
  const capped: PluginLogs = {};
  let jobLeft = MAX_LOG_CHARS_PER_JOB;
  for (const [pluginId, lines] of Object.entries(logs)) {
    const kept: string[] = [];
    let pluginLeft = Math.min(MAX_LOG_CHARS_PER_PLUGIN, jobLeft);
    for (const line of lines) {
      const cut = line.length > MAX_LOG_LINE_CHARS ? `${line.slice(0, MAX_LOG_LINE_CHARS)}…` : line;
      // An empty line still costs one, or a plugin could send any number of them.
      const cost = Math.max(cut.length, 1);
      if (cost > pluginLeft) {
        kept.push(`… ${lines.length - kept.length} more lines dropped`);
        break;
      }
      kept.push(cut);
      pluginLeft -= cost;
    }
    capped[pluginId] = kept;
    jobLeft -= kept.reduce((sum, line) => sum + Math.max(line.length, 1), 0);
  }
  return capped;
}

export const MAX_OUTPUT_FILES = 20_000;
export const MAX_FILE_CHARS: number = 10 * 1024 * 1024;

// A Windows drive prefix such as "C:": absolute on that platform, so refused.
const DRIVE_PREFIX = /^[A-Za-z]:/;

/** A path inside the generated project: relative, "/"-separated, no "..", "." or empty segment, no NUL or backslash. */
export function isSafeRelativePath(value: string): boolean {
  if (value.length === 0 || value.length > 1024) return false;
  if (value.startsWith('/') || DRIVE_PREFIX.test(value) || value.includes('\\') || value.includes('\0')) return false;
  return value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

// A render key is a full sha256: exactly 64 lowercase hex characters, so it is safe in object names and subjects.
const KEY = /^[0-9a-f]{64}$/;
const jobKind = z.enum(['render', 'transition']);

const jobRequestSchema: z.ZodType<JobRequest> = z.object({
  key: z.string().regex(KEY),
  kind: jobKind,
  access: z.object({
    endpoint: z.string().url(),
    region: z.string().min(1).max(64),
    bucket: z.string().min(1).max(255),
    accessKeyId: z.string().min(1).max(512),
    secretAccessKey: z.string().min(1).max(512),
    sessionToken: z.string().min(1).max(8192),
    expiresAt: z.string().min(1).max(64),
  }),
});

const safePath = z.string().refine(isSafeRelativePath, 'unsafe path');
const pluginId = z.string().min(1).max(200);
const fileContent = z.string().max(MAX_FILE_CHARS);

const failedSchema = z.union([
  z.literal('timeout'),
  z.literal('credentials expired'),
  z.literal('bundle missing'),
  z.literal('store refused'),
  z.templateLiteral(['crashed (exit ', z.number(), ')']),
  z.templateLiteral(['crashed (signal ', z.string(), ')']),
  z.templateLiteral(['invalid output (', z.string(), ')']),
]);
// Room for the "dropped" marker on top of the caps capLogs applies.
const logsSchema = z.record(pluginId, z.array(z.string().max(MAX_LOG_LINE_CHARS + 1)).max(MAX_LOG_CHARS_PER_PLUGIN + 1));
const stderrSchema = z.string().max(MAX_LOG_CHARS_PER_PLUGIN);

const jobOutputSchema: z.ZodType<JobOutput> = z.object({
  ordered: z.array(pluginId).max(1000),
  serviceIds: z.array(z.string().max(200)).max(1000),
  files: z
    .record(safePath, fileContent)
    .refine((files) => Object.keys(files).length <= MAX_OUTPUT_FILES, 'too many files'),
  writers: z.record(safePath, pluginId),
  errors: z.array(z.string().max(16_000)).max(1000),
  failed: failedSchema.optional(),
  logs: logsSchema.optional(),
  stderr: stderrSchema.optional(),
});

const jobResultSchema: z.ZodType<JobResult> = z.object({
  key: z.string().regex(KEY),
  kind: jobKind,
  failed: failedSchema.optional(),
  errors: z.array(z.string().max(16_000)).max(1000),
  logs: logsSchema,
  stderr: stderrSchema.optional(),
});

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

function parseWith<T>(schema: z.ZodType<T>, raw: string): Parsed<T> {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    // JSON.parse quotes the input in its message, and the input is plugin output.
    return { ok: false, reason: 'not JSON' };
  }
  const result = schema.safeParse(data);
  if (result.success) return { ok: true, value: result.data };
  const issue = result.error.issues[0]!;
  return { ok: false, reason: `${String(issue.path[0] ?? 'root')}: ${issue.code}` };
}

/** Checks a job's output read across a process or network boundary; the reason names a field and a code, never the data. */
export function parseJobOutput(raw: string): Parsed<JobOutput> {
  return parseWith(jobOutputSchema, raw);
}

/** Checks the result message a job ended with, the same way as parseJobOutput. */
export function parseJobResult(raw: string): Parsed<JobResult> {
  return parseWith(jobResultSchema, raw);
}

/** The job message off the queue, or null when it is not a usable request. */
export function parseJobRequest(data: unknown): JobRequest | null {
  const result = jobRequestSchema.safeParse(data);
  return result.success ? result.data : null;
}
