import { spawn } from 'node:child_process';
import { constants } from 'node:os';

export type InheritedOptions = { env?: NodeJS.ProcessEnv; cwd?: string; forwardSignals?: boolean };

/**
 * Runs a program with this terminal, as if the user had typed it, and resolves its exit code: 128 + the signal number when a
 * signal ended it, as a shell reports it. With forwardSignals, ctrl-c and SIGTERM reach it and the listeners go when it ends.
 * npm's .cmd and .ps1 shims on Windows start only through the shell.
 */
export function runInherited(command: string[], options: InheritedOptions = {}): Promise<number> {
  const [program, ...args] = command;
  const shell = process.platform === 'win32' && /\.(cmd|ps1)$/i.test(program!);
  return new Promise((resolve, reject) => {
    const child = spawn(program!, args, { stdio: 'inherit', shell, env: options.env, cwd: options.cwd });
    const forwarded = options.forwardSignals ? (['SIGINT', 'SIGTERM'] as const).map((signal) => [signal, () => child.kill(signal)] as const) : [];
    for (const [signal, listener] of forwarded) process.on(signal, listener);
    const release = (): void => {
      for (const [signal, listener] of forwarded) process.off(signal, listener);
    };
    child.once('error', (error) => {
      release();
      reject(error);
    });
    child.once('exit', (code, signal) => {
      release();
      resolve(code ?? 128 + (signal ? (constants.signals[signal] ?? 1) : 1));
    });
  });
}
