import type { Command } from 'commander';
import { readProjectState, requireCredentials, type Credentials } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { callPlatformProjectApi, fetchProjects, type ProjectSummary } from '../../../packages/cli-kit/src/platform';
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
  // How the user named the project (--project or a <project> argument): the platform knows a project by its id only.
  program.hook('preAction', (_program, action) => {
    named = projectKeyOf(action);
  });
  setDefaultTransport(
    apiTransport(async (request) => {
      const credentials = requireCredentials();
      const segments = [...request.segments];
      if (named !== undefined && segments[0] === 'project-service' && segments[1] === named) segments[1] = await resolveProject(credentials, named);
      return callPlatformProjectApi(credentials, { ...request, segments });
    }),
  );
}

let named: string | undefined;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the user typed for the project, unless it is an id already: the --project option or a <project> argument. */
export function projectKeyOf(action: Command): string | undefined {
  const index = action.registeredArguments.findIndex((argument) => argument.name() === 'project');
  const value = index >= 0 ? action.processedArgs[index] : action.getOptionValue('project');
  return typeof value === 'string' && !UUID.test(value) ? value : undefined;
}

/**
 * The id of a project named by its slug or its name, case ignored: the slug first, since it is unique; a name two
 * projects share is refused with their slugs.
 */
export function pickProject(projects: ProjectSummary[], key: string): string {
  const wanted = key.toLowerCase();
  const bySlug = projects.find((project) => project.slug.toLowerCase() === wanted);
  if (bySlug) return bySlug.id;
  const byName = projects.filter((project) => project.name.toLowerCase() === wanted);
  if (byName.length === 1) return byName[0]!.id;
  if (byName.length > 1) throw new CliError('usage', `${byName.length} platform projects are named ${key}`, `Name one by its slug: ${byName.map((project) => project.slug).join(', ')}.`);
  throw new CliError('not_found', `no platform project with the slug or name ${key}`, 'List them with `genara cloud projects list`.');
}

async function resolveProject(credentials: Credentials, key: string): Promise<string> {
  return pickProject(await fetchProjects(credentials), key);
}

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export const report = (error: unknown): number => reportFailure(error);
