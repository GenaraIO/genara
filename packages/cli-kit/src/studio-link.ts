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
  child.once('exit', fail);
  child.once('error', fail);
  return {
    call: (request) =>
      new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        child.stdin.write(`${JSON.stringify(request)}\n`);
      }),
    close: () => {
      child.removeListener('exit', fail);
      child.stdin.end();
    },
  };
}

/** Runs one hidden command of local-workspace with this terminal, as if the user had typed it; resolves its exit code. */
export const runStudioCommand = (words: string[], studio: FoundExtension = requireStudio()): Promise<number> => runInherited([...studio.command, ...words], { forwardSignals: true });
