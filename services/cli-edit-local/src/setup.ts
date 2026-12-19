import type { Command } from 'commander';
import { readProjectState } from '../../../packages/core/src/config';
import { openLocalApi, type ResourceLink } from '../../../packages/cli-kit/src/serve-link';
import { addGlobalOptions, apiTransport, defaultProject, report as reportFailure } from '../../../packages/cli-kit/src/commander';
import { setDefaultTransport } from './transport.js';

/**
 * The local projects live in the database of the serve extension: every call goes to `genara serve api`, started on the
 * first call and ended after the command. --project defaults to the project of the folder.
 * Your code goes here; the render keeps your edits.
 */
let link: ResourceLink | undefined;

// The serve extension runs while its stdin is open: it ends with the command, whether that succeeds or fails.
const closeLink = (): void => {
  link?.close();
  link = undefined;
};

export function setup(program: Command): void {
  addGlobalOptions(program, { silence: false });
  defaultProject(program, readProjectState(process.cwd())?.projectId);
  setDefaultTransport(apiTransport((request) => (link ??= openLocalApi()).call(request)));
  program.hook('postAction', closeLink);
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export function report(error: unknown): number {
  closeLink();
  return reportFailure(error);
}
