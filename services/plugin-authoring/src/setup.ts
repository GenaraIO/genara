import type { Command } from 'commander';
import { addGlobalOptions, report as reportFailure } from '../../../packages/cli-kit/src/commander';

/**
 * The global options on every command.
 */
export function setup(program: Command): void {
  addGlobalOptions(program);
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export const report = (error: unknown): number => reportFailure(error);
