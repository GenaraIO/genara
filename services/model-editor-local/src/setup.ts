import type { Command } from 'commander';
import { readProjectState } from '../../../packages/core/src/config';
import { openLocalApi, type ResourceLink } from '../../../packages/cli-kit/src/studio-link';
import { addGlobalOptions, apiTransport, defaultProject, printAnswer, refuseEmptyUpdates, report as reportFailure } from '../../../packages/cli-kit/src/commander';
import { setDefaultTransport, setPrinter } from './transport.js';

/**
 * The local projects live in the database of local-workspace: every call goes to `genara studio api`, started on the
 * first call and ended after the command. --project defaults to the project of the folder.
 * Your code goes here; the render keeps your edits.
 */
let link: ResourceLink | undefined;

// local-workspace runs while its stdin is open: it ends with the command, whether that succeeds or fails.
const closeLink = (): void => {
  link?.close();
  link = undefined;
};

export function setup(program: Command): void {
  addGlobalOptions(program, { silence: false, details: true });
  // Answers print short, like kubectl get; --details as YAML, --json as JSON.
  setPrinter(printAnswer);
  refuseEmptyUpdates(program);
  defaultProject(program, readProjectState(process.cwd())?.projectId);
  setDefaultTransport(apiTransport((request) => (link ??= openLocalApi()).call(request)));
  program.hook('postAction', closeLink);
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export function report(error: unknown): number {
  closeLink();
  return reportFailure(error);
}
