import type { Command } from 'commander';
import { readProjectState, requireCredentials, type Credentials } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { callPlatformProjectApi, fetchProjects } from '../../../packages/cli-kit/src/platform';
import { addGlobalOptions, apiTransport, defaultProject, printAnswer, report as reportFailure } from '../../../packages/cli-kit/src/commander';
import { setDefaultTransport, setPrinter } from './transport.js';

/**
 * `genara cloud …` edits the projects on the platform with the login of `genara login`. --project defaults to the
 * project the folder is linked to.
 * Your code goes here; the render keeps your edits.
 */
export function setup(program: Command): void {
  addGlobalOptions(program, { silence: false, details: true });
  // Answers print short, like kubectl get; --details as YAML, --json as JSON.
  setPrinter(printAnswer);
  defaultProject(program, readProjectState(process.cwd())?.projectId);
  // The slug of --project, kept for the transport: the platform knows a project by its id only.
  program.hook('preAction', (_program, action) => {
    const project = action.getOptionValue('project') as unknown;
    slug = typeof project === 'string' && !UUID.test(project) ? project : undefined;
  });
  setDefaultTransport(
    apiTransport(async (request) => {
      const credentials = requireCredentials();
      const segments = [...request.segments];
      if (slug !== undefined && segments[1] === slug) segments[1] = await resolveProject(credentials, slug);
      return callPlatformProjectApi(credentials, { ...request, segments });
    }),
  );
}

let slug: string | undefined;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id of a project named by its slug: --project takes the slug too, as on the local projects and in `genara link`. */
async function resolveProject(credentials: Credentials, key: string): Promise<string> {
  const projects = await fetchProjects(credentials);
  const found = projects.find((project) => project.slug.toLowerCase() === key.toLowerCase());
  if (!found) throw new CliError('not_found', `no platform project with the slug ${key}`, 'List them with `genara link --list`.');
  return found.id;
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export const report = (error: unknown): number => reportFailure(error);
