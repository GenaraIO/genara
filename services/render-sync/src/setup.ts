import type { Command } from 'commander';
import { addGlobalOptions, report as reportFailure } from '../../../packages/cli-kit/src/commander';
import { registerConflicts } from './conflicts';

/**
 * The global options on every command. `login --pat` takes its token as an optional value: without one it is asked for.
 * Your code goes here; the render keeps your edits.
 */
export function setup(program: Command): void {
  registerConflicts(program);
  addGlobalOptions(program);
  const pat = program.commands.find((command) => command.name() === 'login')?.options.find((option) => option.long === '--pat');
  if (pat) {
    pat.required = false;
    pat.optional = true;
    pat.flags = '--pat [value]';
  }
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export const report = (error: unknown): number => reportFailure(error);
