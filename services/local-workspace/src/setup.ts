import type { Command } from 'commander';
import { addGlobalOptions, hideCommand, report as reportFailure } from '../../../packages/cli-kit/src/commander';

/**
 * The global options on every command; studio api, studio render-project and studio changes are for the other extensions, not in the help.
 * Your code goes here; the render keeps your edits.
 */
export function setup(program: Command): void {
  addGlobalOptions(program);
  hideCommand(program, ['studio', 'api']);
  hideCommand(program, ['studio', 'render-project']);
  hideCommand(program, ['studio', 'changes']);
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export const report = (error: unknown): number => reportFailure(error);
