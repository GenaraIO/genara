import type { Command } from 'commander';
import { readProjectState, requireCredentials } from '../../../packages/core/src/config';
import { callPlatformProjectApi } from '../../../packages/cli-kit/src/platform';
import { addGlobalOptions, apiTransport, defaultProject, report as reportFailure } from '../../../packages/cli-kit/src/commander';
import { setDefaultTransport } from './transport.js';

/**
 * `genara cloud …` edits the projects on the platform with the login of `genara login`. --project defaults to the
 * project the folder is linked to.
 * Your code goes here; the render keeps your edits.
 */
export function setup(program: Command): void {
  addGlobalOptions(program, { silence: false });
  defaultProject(program, readProjectState(process.cwd())?.projectId);
  setDefaultTransport(apiTransport((request) => callPlatformProjectApi(requireCredentials(), request)));
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export const report = (error: unknown): number => reportFailure(error);
