import { fetchProject, streamChanges } from '../../../packages/cli-kit/src/platform';
import { backendOf, requireCredentials, requirePlatformProject, requireProjectState, type Credentials } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { openLocalApi, streamStudioLines, type ResourceLink } from '../../../packages/cli-kit/src/studio-link';
import { pullOnce, type RunOutcome } from './run';

/** Local wall-clock time as HH:MM:SS, so a long watch shows when each sync ran. */
export const formatClock = (date: Date = new Date()): string =>
  [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':');

/** The error line of a failed pull, plus its hint when it has one. */
export const formatPullError = (error: unknown): string => {
  const message = `  ${error instanceof Error ? error.message : String(error)}`;
  return error instanceof CliError && error.hint ? `${message}\n  hint: ${error.hint}` : message;
};

/** "Shop (shop)" for the start line; the bare id when the platform does not answer, so watch still starts. */
export async function describeProject(credentials: Credentials, projectId: string): Promise<string> {
  try {
    const project = await fetchProject(credentials, projectId);
    return project.slug === '' || project.slug === project.name ? project.name : `${project.name} (${project.slug})`;
  } catch {
    return `project ${projectId}`;
  }
}

/** "Shop (shop, local)" for the start line of a local project; the bare id when local-workspace does not answer. */
export async function describeLocalProject(projectId: string, open: () => ResourceLink = () => openLocalApi()): Promise<string> {
  let link: ResourceLink | undefined;
  try {
    link = open();
    const answer = await link.call({ method: 'GET', segments: ['project', projectId] });
    const project = answer.body as { name?: string };
    if (answer.status !== 200 || !project.name) return `local project ${projectId}`;
    const { slug } = (await link.call({ method: 'GET', segments: ['project-local', 'by-slug', projectId] })).body as { slug?: string };
    return `${project.name} (${slug && slug !== project.name ? `${slug}, ` : ''}local)`;
  } catch {
    return `local project ${projectId}`;
  } finally {
    link?.close();
  }
}

/**
 * Where watch learns of changes: the project's name for the start line, and its change stream, which calls onTick for
 * every change until it ends or the signal aborts. A cloud project streams from the platform, a local one from the
 * local database through local-workspace; the loop around them is the same.
 */
export type ChangeSource = {
  describe: () => Promise<string>;
  stream: (onTick: () => void, signal: AbortSignal) => Promise<void>;
};

/** The change stream of a cloud project: `changes/stream` of the platform. */
export function cloudSource(root: string, options: Pick<WatchOptions, 'stream' | 'describe'> = {}): ChangeSource {
  const credentials = requireCredentials();
  const state = requirePlatformProject(root);
  return {
    describe: () => (options.describe ?? describeProject)(credentials, state.platformProjectId),
    stream: (onTick, signal) => (options.stream ?? streamChanges)(credentials, state.platformProjectId, onTick, signal),
  };
}

/** The change stream of a local project: `genara studio changes`, one line per change of its specification. */
export function localSource(root: string): ChangeSource {
  const { projectId } = requireProjectState(root);
  return {
    describe: () => describeLocalProject(projectId),
    stream: (onTick, signal) => streamStudioLines(['changes', '--project', projectId], (event) => event.event === 'change' && onTick(), signal),
  };
}

// Ends early on abort, so ctrl-c during a retry wait does not sit out the backoff.
const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });

/** Bursts of changes (a restore touches many entities) become one pull. */
export const DEBOUNCE_MS = 300;

const RETRY_BASE_MS = 5000;

/** Caps the retry wait; a stream that keeps failing is not helped by hammering it. */
export const MAX_BACKOFF_MS = 120_000;

export const backoffAfter = (previous: number, base: number): number =>
  Math.min(previous === 0 ? base * 2 : previous * 2, MAX_BACKOFF_MS);

/** The wait before a failed pull runs again: what the server asked for (429 Retry-After), else a growing backoff. */
export const pullRetryAfter = (error: unknown, previous: number, base: number): number => {
  const asked = error instanceof CliError ? error.retryAfterMs : undefined;
  if (asked !== undefined) return Math.max(asked, 1000);
  return previous === 0 ? base : Math.min(previous * 2, MAX_BACKOFF_MS);
};

/**
 * Pulls once, then again for every change the project's change stream announces. Deliberately not a file watcher:
 * the trigger is a change of the specification, on genara.io or in the local database. A tick missed while the stream
 * was down is healed by the next one. A failed pull is retried until it goes through, so no change is lost.
 */
export type WatchOptions = {
  onPull?: (outcome: RunOutcome) => void;
  /** Replaceable for tests: one pull, and where the changes come from (by default by the folder's backend). */
  pull?: (root: string) => Promise<RunOutcome>;
  source?: ChangeSource;
  /** The platform's stream and project lookup of a cloud project; tests replace them. */
  stream?: typeof streamChanges;
  describe?: typeof describeProject;
  /** First wait before a failed pull runs again; tests shorten it. */
  retryBaseMs?: number;
};

export async function watchCommand(root: string, options: WatchOptions = {}): Promise<void> {
  const source = options.source ?? (backendOf(requireProjectState(root)) === 'local' ? localSource(root) : cloudSource(root, options));
  const controller = new AbortController();

  console.log(`watching ${await source.describe()} — ctrl-c to stop`);
  let stopped = false;
  process.on('SIGINT', () => {
    stopped = true;
    controller.abort();
  });

  // One pull at a time: a tick that arrives meanwhile queues exactly one more. A failed pull schedules
  // its own retry; a tick in the meantime replaces that retry, since the next pull fetches everything anyway.
  let running: Promise<void> = Promise.resolve();
  let retry: ReturnType<typeof setTimeout> | undefined;
  let retryWait = 0;
  let staleSince: string | undefined;
  const pull = (): void => {
    clearTimeout(retry);
    running = running
      .then(async () => {
        console.log(`${formatClock()} sync`);
        const outcome = await (options.pull ?? pullOnce)(root);
        if (staleSince !== undefined) console.log(`  caught up (stale since ${staleSince})`);
        staleSince = undefined;
        retryWait = 0;
        options.onPull?.(outcome);
      })
      .catch((error: unknown) => {
        console.error(formatPullError(error));
        if (stopped) return;
        staleSince ??= formatClock();
        retryWait = pullRetryAfter(error, retryWait, options.retryBaseMs ?? RETRY_BASE_MS);
        console.error(`  stale since ${staleSince} — retrying in ${Math.ceil(retryWait / 1000)}s`);
        retry = setTimeout(pull, retryWait);
      });
  };
  let pending: ReturnType<typeof setTimeout> | undefined;
  const onTick = (): void => {
    clearTimeout(retry);
    clearTimeout(pending);
    pending = setTimeout(pull, DEBOUNCE_MS);
  };

  pull();
  let backoff = 0;
  while (!stopped) {
    try {
      await source.stream(onTick, controller.signal);
      backoff = 0;
    } catch (error) {
      if (stopped) break;
      backoff = backoffAfter(backoff, RETRY_BASE_MS);
      console.error(`${formatClock()} ${error instanceof Error ? error.message : String(error)} — retrying in ${backoff / 1000}s`);
      await sleep(backoff, controller.signal);
    }
  }
  clearTimeout(pending);
  clearTimeout(retry);
  await running;
}
