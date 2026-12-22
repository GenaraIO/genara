import { CommanderError, type Command } from 'commander';
import { BACKENDS, backendOf, findProjectRoot, platformProjectOf, readProjectState, requireCredentials, type Backend, type Credentials, type ProjectState } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { callPlatformProjectApi, fetchProjects, type ProjectSummary } from '../../../packages/cli-kit/src/platform';
import { openLocalApi, type ResourceLink } from '../../../packages/cli-kit/src/studio-link';
import { acceptPluginRefs, addGlobalOptions, apiTransport, currentFlags, defaultProject, printAnswer, refuseEmptyUpdates, report as reportFailure } from '../../../packages/cli-kit/src/commander';
import { nameOwners, unnamedOwners } from './owners.js';
import { setDefaultTransport, setPrinter } from './transport.js';
import { runSchema } from './schema.js';

/**
 * `genara model …` edits the model of the project folder it runs in (or below): .genara/project.json says which project
 * and where it lives, local (the database of local-workspace, through `genara studio api`) or cloud (the platform, with
 * the login of `genara login`). --backend overrides where, --project which project.
 * Your code goes here; the render keeps your edits.
 */
export function setup(program: Command): void {
  addGlobalOptions(program, { silence: false, details: true });
  program.option('--backend <name>', 'local or cloud: where the model is edited; defaults to the backend of the project folder');
  const root = findProjectRoot(process.cwd());
  const state = root ? readProjectState(root) : null;
  // Read before commander parses: --project must have its default before the required options are checked.
  backend = chooseBackend(backendFlag(process.argv), state);
  // Answers print short, like kubectl get; --details as YAML, --json as JSON. On the platform the owner of a project is
  // shown by its name, not the id of its namespace.
  setPrinter((value) => printAnswer(currentFlags().json || backend !== 'cloud' ? value : nameOwners(value, owners, currentFlags().details === true)));
  addSchemaCommand(program);
  refuseEmptyUpdates(program);
  acceptPluginRefs(program);
  defaultProject(program, state && backend ? projectOf(state, backend) : undefined);
  program.hook('preAction', (_program, action) => {
    named = projectKeyOf(action);
  });
  program.hook('postAction', closeLink);

  const local = apiTransport((request) => (link ??= openLocalApi()).call(request));
  const cloud = apiTransport(async (request) => {
    const credentials = requireCredentials();
    const segments = [...request.segments];
    // The platform knows a project by its id only. Every service of the model takes the project as its first path
    // segment (project-service, history-service …), history-service also in the query.
    if (named !== undefined && segments[1] === named) segments[1] = await resolveProject(credentials, named);
    const query = named !== undefined && request.query?.projectId === named ? { ...request.query, projectId: await resolveProject(credentials, named) } : request.query;
    return callPlatformProjectApi(credentials, { ...request, segments, query });
  });
  setDefaultTransport(async (request) => {
    if (backend === undefined) throw noFolder();
    if (backend === 'local') return local(request);
    const answer = await cloud(request);
    if (!currentFlags().json && unnamedOwners(answer).some((id) => !owners.has(id))) await learnOwners(requireCredentials());
    return answer;
  });
}

const SCHEMA_HELP = `
The format of the model as the specification holds it (.genara/spec.json, genara render --spec): field names, types,
required fields, allowed values. A part kept by id (services, tables …) answers the schema of one entry.
\`genara model <noun> create --help\` names the options of a command; the server sets ids, project and timestamps.
Data types list their fields inline (--fields); one field is \`genara model schema fields\`.

Examples:
  genara model schema              the parts
  genara model schema tables       one table: columns, foreignKeys, indexes
  genara model schema endpoints`;

/** `genara model schema [part]`, offline: the spec library's schema, no project needed. */
function addSchemaCommand(program: Command): void {
  const model = program.commands.find((command) => command.name() === 'model') ?? program.command('model');
  model.addHelpText('after', '\nThe format of each part, with field names, types and allowed values: `genara model schema <part>`.');
  model
    .command('schema')
    .description('print the JSON Schema of a part of the model: services, endpoints, data-types, fields, tables …')
    .argument('[part]', 'a part of the specification, as the nouns name it; none lists them')
    .addHelpText('after', SCHEMA_HELP)
    .action((part: string | undefined) => runSchema(part, currentFlags().json === true));
}

let backend: Backend | undefined;
let named: string | undefined;
let link: ResourceLink | undefined;
// The names of the owner namespaces, from the project list: its rows carry each owner's name in their address.
const owners = new Map<string, string>();

// local-workspace runs while its stdin is open: it ends with the command, whether that succeeds or fails.
const closeLink = (): void => {
  link?.close();
  link = undefined;
};

/** The value of --backend in the arguments, in either spelling. */
export function backendFlag(argv: string[]): string | undefined {
  const index = argv.findIndex((arg) => arg === '--backend' || arg.startsWith('--backend='));
  if (index < 0) return undefined;
  return argv[index]!.includes('=') ? argv[index]!.slice('--backend='.length) : argv[index + 1];
}

/** Where the model is edited: the flag, else the backend of the project folder; none outside a folder. */
export function chooseBackend(flag: string | undefined, state: ProjectState | null): Backend | undefined {
  if (flag !== undefined) {
    if (!(BACKENDS as readonly string[]).includes(flag)) throw new CliError('usage', `--backend is ${flag}`, 'It is local or cloud.');
    return flag as Backend;
  }
  return state ? backendOf(state) : undefined;
}

/** The folder's project on a backend: its own there, or on the platform the one a local project is linked to. */
export function projectOf(state: ProjectState, on: Backend): string | undefined {
  return on === 'cloud' ? platformProjectOf(state) : backendOf(state) === 'local' ? state.projectId : undefined;
}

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
  throw new CliError('not_found', `no platform project with the slug or name ${key}`, 'List them with `genara model projects list --backend cloud`.');
}

async function resolveProject(credentials: Credentials, key: string): Promise<string> {
  return pickProject(await fetchProjects(credentials), key);
}

const noFolder = (): CliError =>
  new CliError('not_linked', 'no project folder here or above', 'Run it in a project folder: `genara init` makes a local one, `genara link` binds one to a platform project. Elsewhere name both: --backend local|cloud and --project.');

/** A command failed: the message and hint, or a JSON line under --json; the exit code says what kind of failure. */
export function report(error: unknown): number {
  closeLink();
  // Outside a project folder the missing --project means the missing folder.
  const missingProject = error instanceof CommanderError && error.code === 'commander.missingMandatoryOptionValue' && error.message.includes("'--project");
  return reportFailure(backend === undefined && missingProject ? noFolder() : error);
}
