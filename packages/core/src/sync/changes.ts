import { createHash } from 'node:crypto';
import { buildProjectSpecification } from '../spec/build';
import { readProjectGraph } from '../spec/export';

/** How often the local database is asked whether the project changed: a local edit shows in watch within this. */
export const LOCAL_POLL_MS = 500;

/**
 * A fingerprint of what a render reads: the project's specification, built but not checked, so an edit that leaves
 * the model invalid is a change as well; the pull it starts says what is wrong.
 */
export async function fingerprintProject(projectId: string): Promise<string> {
  return createHash('sha256').update(JSON.stringify(buildProjectSpecification(await readProjectGraph(projectId)))).digest('hex');
}

const wait = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

/**
 * The change stream of a local project, as the platform's `changes/stream` is for a cloud one: onTick for every change
 * of its specification, from any process that writes the local database (the web app, genara model, an agent).
 * Runs until the signal aborts; a failed read is reported once and tried again with the next poll.
 */
export async function watchProjectChanges(
  projectId: string,
  onTick: () => void,
  signal: AbortSignal,
  options: { pollMs?: number; fingerprint?: (projectId: string) => Promise<string>; onError?: (error: unknown) => void } = {},
): Promise<void> {
  const fingerprint = options.fingerprint ?? ((id: string) => fingerprintProject(id));
  let last = await fingerprint(projectId);
  let failing = false;
  while (!signal.aborted) {
    await wait(options.pollMs ?? LOCAL_POLL_MS, signal);
    if (signal.aborted) break;
    try {
      const next = await fingerprint(projectId);
      failing = false;
      if (next === last) continue;
      last = next;
      onTick();
    } catch (error) {
      if (!failing) options.onError?.(error);
      failing = true;
    }
  }
}
