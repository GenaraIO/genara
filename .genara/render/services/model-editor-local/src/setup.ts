import type { Command } from 'commander';

/**
 * Runs once every command is registered: add global options, hooks and help here, and set the transport with setDefaultTransport from ./transport.js when the API is not reached over HTTP.
 * Your code goes here; the render keeps your edits.
 */
export function setup(program: Command): void {
  void program;
}

/** A command failed: print it and return the exit code. */
export function report(error: unknown): number {
  console.error(error instanceof Error ? error.message : String(error));
  return 1;
}
