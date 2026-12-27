import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { runInherited } from './child';
import { CliError } from '../../core/src/errors';
import { findExtensions, type FoundExtension } from './discovery';
import type { ResourceAnswer, ResourceCall } from './resources';

/** local-workspace, which holds the local database and the web app; a usage error with the install line when missing. */
export function requireStudio(extensions: Map<string, FoundExtension> = findExtensions()): FoundExtension {
  const studio = extensions.get('studio');
  if (!studio) throw new CliError('usage', 'this command needs the local database, which comes with local-workspace', 'Install it: genara extension install local-workspace');
  return studio;
}

/** A way to the local project API for the length of one command; close it when done. */
export type ResourceLink = {
  call: (request: ResourceCall) => Promise<ResourceAnswer>;
  close: () => void;
};

/**
 * Starts `genara studio api` for one command: one JSON request per line on its stdin, one answer per line on its stdout.
 * The database is opened once for every call of the command.
 */
export function openLocalApi(studio: FoundExtension = requireStudio()): ResourceLink {
  const [program, ...leading] = studio.command;
  const child = spawn(program!, [...leading, 'api'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let errors = '';
  child.stderr.on('data', (chunk: Buffer) => {
    errors = `${errors}${chunk.toString()}`.slice(-2000);
  });
  const lines = createInterface({ input: child.stdout });
  const waiting: { resolve: (answer: ResourceAnswer) => void; reject: (error: Error) => void }[] = [];
  lines.on('line', (line) => {
    const next = waiting.shift();
    if (!next) return;
    try {
      next.resolve(JSON.parse(line) as ResourceAnswer);
    } catch {
      next.reject(new CliError('error', `local-workspace answered something that is not JSON: ${line.slice(0, 200)}`));
    }
  });
  const fail = (): void => {
    const error = new CliError('error', `local-workspace stopped: ${errors.trim() || 'no message'}`, 'Run `genara studio --help` to check the installation.');
    for (const entry of waiting.splice(0)) entry.reject(error);
  };
  // Not on exit: what the process wrote last may still be on its way then.
  child.once('close', fail);
  child.once('error', fail);
  return {
    call: (request) =>
      new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        child.stdin.write(`${JSON.stringify(request)}\n`);
      }),
    close: () => {
      child.removeListener('close', fail);
      child.stdin.end();
    },
  };
}

/** Runs one hidden command of local-workspace with this terminal, as if the user had typed it; resolves its exit code. */
export const runStudioCommand = (words: string[], studio: FoundExtension = requireStudio()): Promise<number> => runInherited([...studio.command, ...words], { forwardSignals: true });

const parseJson = <T>(text: string): T | null => {
  try {
    return text.trim() === '' ? null : (JSON.parse(text) as T);
  } catch {
    return null;
  }
};

/**
 * Runs one hidden command of local-workspace with --json and reads its answer from stdout. A failure it reports as
 * JSON on stderr comes back as the same CliError, unless it answered on stdout as well (a render that failed says
 * why in its answer); any other line on stderr reaches this terminal. Resolves the exit code with the answer.
 */
export function runStudioJson<T>(words: string[], studio: FoundExtension = requireStudio()): Promise<{ code: number; answer: T | null }> {
  const [program, ...leading] = studio.command;
  return new Promise((resolve, reject) => {
    const child = spawn(program!, [...leading, ...words, '--json'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let failure: CliError | null = null;
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
    createInterface({ input: child.stderr }).on('line', (line) => {
      const error = parseJson<{ error?: { code?: string; message?: string; hint?: string } }>(line)?.error;
      if (error?.message) failure = new CliError(error.code ?? 'error', error.message, error.hint);
      else process.stderr.write(`${line}\n`);
    });
    child.once('error', reject);
    child.once('close', (code) => {
      const answer = parseJson<T>(out);
      if (!answer && failure) reject(failure);
      else resolve({ code: code ?? 1, answer });
    });
  });
}

/**
 * Runs a long-lived hidden command of local-workspace that prints one JSON line per event, and calls onLine with each
 * until it ends or the signal aborts; aborting closes its stdin, which ends it. Rejects when it ends with a failure.
 */
export function streamStudioLines(words: string[], onLine: (value: Record<string, unknown>) => void, signal: AbortSignal, studio: FoundExtension = requireStudio()): Promise<void> {
  const [program, ...leading] = studio.command;
  return new Promise((resolve, reject) => {
    const child = spawn(program!, [...leading, ...words], { stdio: ['pipe', 'pipe', 'pipe'] });
    let errors = '';
    child.stderr.on('data', (chunk: Buffer) => (errors = `${errors}${chunk.toString()}`.slice(-2000)));
    createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        onLine(JSON.parse(line) as Record<string, unknown>);
      } catch {
        // A line that is not JSON is no event.
      }
    });
    const stop = (): void => void child.stdin.end();
    signal.addEventListener('abort', stop, { once: true });
    child.once('error', reject);
    child.once('close', (code) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted || code === 0) resolve();
      else reject(new CliError('error', `the change stream of local-workspace ended: ${errors.trim() || `exit code ${code}`}`));
    });
  });
}
