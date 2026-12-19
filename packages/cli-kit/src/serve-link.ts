import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { runInherited } from './child';
import { CliError } from '../../core/src/errors';
import { findExtensions, type FoundExtension } from './discovery';
import type { ResourceAnswer, ResourceCall } from './resources';

/** The serve extension, which holds the local database and the web app; a usage error with the install line when missing. */
export function requireServe(extensions: Map<string, FoundExtension> = findExtensions()): FoundExtension {
  const serve = extensions.get('serve');
  if (!serve) throw new CliError('usage', 'this command needs the local database, which comes with the serve extension', 'Install it: genara extension install serve');
  return serve;
}

/** A way to the local project API for the length of one command; close it when done. */
export type ResourceLink = {
  call: (request: ResourceCall) => Promise<ResourceAnswer>;
  close: () => void;
};

/**
 * Starts `genara serve api` for one command: one JSON request per line on its stdin, one answer per line on its stdout.
 * The database is opened once for every call of the command.
 */
export function openLocalApi(serve: FoundExtension = requireServe()): ResourceLink {
  const [program, ...leading] = serve.command;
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
      next.reject(new CliError('error', `the serve extension answered something that is not JSON: ${line.slice(0, 200)}`));
    }
  });
  const fail = (): void => {
    const error = new CliError('error', `the serve extension stopped: ${errors.trim() || 'no message'}`, 'Run `genara serve --help` to check the installation.');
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

/** Runs one hidden command of the serve extension with this terminal, as if the user had typed it; resolves its exit code. */
export const runServeCommand = (words: string[], serve: FoundExtension = requireServe()): Promise<number> => runInherited([...serve.command, ...words], { forwardSignals: true });
