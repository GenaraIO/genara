import type { Command } from 'commander';
import { readProjectState, requireCredentials, type Credentials } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { callPlatformProjectApi, fetchProjects, type ProjectSummary } from '../../../packages/cli-kit/src/platform';
import { addGlobalOptions, apiTransport, currentFlags, defaultProject, printAnswer, refuseEmptyUpdates, report as reportFailure } from '../../../packages/cli-kit/src/commander';
import { nameOwners, unnamedOwners } from './owners.js';
import { setDefaultTransport, setPrinter } from './transport.js';

/**
 * `genara cloud …` edits the projects on the platform with the login of `genara login`. --project defaults to the
 * project the folder is linked to.
 * Your code goes here; the render keeps your edits.
 */
export function setup(program: Command): void {
  addGlobalOptions(program, { silence: false, details: true });
  // Answers print short, like kubectl get; --details as YAML, --json as JSON.
  // The owner of a project by its name, not the id of its namespace; --json prints the answer as the API gave it.
  setPrinter((value) => printAnswer(currentFlags().json ? value : nameOwners(value, owners, currentFlags().details === true)));
  refuseEmptyUpdates(program);
  defaultProject(program, readProjectState(process.cwd())?.projectId);
  // How the user named the project (--project or a <project> argument): the platform knows a project by its id only.
  program.hook('preAction', (_program, action) => {
    named = projectKeyOf(action);
  });
  const transport = apiTransport(async (request) => {
    const credentials = requireCredentials();
    const segments = [...request.segments];
    // Every service of the model takes the project as its first path segment (project-service, history-service …).
    if (named !== undefined && segments[1] === named) segments[1] = await resolveProject(credentials, named);
    // history-service takes the project in the query.
    const query = named !== undefined && request.query?.projectId === named ? { ...request.query, projectId: await resolveProject(credentials, named) } : request.query;
    return callPlatformProjectApi(credentials, { ...request, segments, query });
  });
  setDefaultTransport(async (request) => {
    const answer = await transport(request);
    if (!currentFlags().json && unnamedOwners(answer).some((id) => !owners.has(id))) await learnOwners(requireCredentials());
    return answer;
  });
}

let named: string | undefined;
// The names of the owner namespaces, from the project list: its rows carry each owner's name in their address.
const owners = new Map<string, string>();

async function learnOwners(credentials: Credentials): Promise<void> {
  for (const project of await fetchProjects(credentials).catch(() => [])) if (project.owner) owners.set(project.owner.id, project.owner.name);
}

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
