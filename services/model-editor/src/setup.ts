import { CommanderError, type Command } from 'commander';
import { BACKENDS, backendOf, findProjectRoot, STATE_DIR, readProjectState, requireCredentials, type Backend, type Credentials, type ProjectState } from '../../../packages/core/src/config';
import { CliError } from '../../../packages/core/src/errors';
import { callPlatformProjectApi, completeProjects, fetchProjects, type ProjectSummary } from '../../../packages/cli-kit/src/platform';
import { openLocalApi, type ResourceLink } from '../../../packages/cli-kit/src/studio-link';
import { acceptPluginRefs, acceptShortFields, acceptWordAs, addGlobalOptions, apiTransport, currentFlags, defaultProject, printAnswer, refuseEmptyUpdates, report as reportFailure, requireBeforeAction, acceptOptionAlias, refuseOptionAsValue } from '../../../packages/cli-kit/src/commander';
import { nameOwners, unnamedOwners } from './owners.js';
import { answersProjects, joinSlugs, readSlugs } from './slugs.js';
import { setDefaultTransport, setPrinter, type ApiRequest } from './transport.js';
import { sendWithNames } from '../../../packages/cli-kit/src/names';
import { expandShortForms, type TableRow } from '../../../packages/cli-kit/src/short-forms';
import { deleteAskingFirst } from '../../../packages/cli-kit/src/cascade';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { applyModel, type ApplyChange, type ModelFile } from './apply.js';
import { describeChanges, type ChangedRow } from './changed-lines.js';
import { explainLanguage } from './language.js';
import { readAffected, readTracer } from './impact.js';
import { buildNames, FILE_EXAMPLE, NAMED_LISTS, nameKind, type Entry } from './lines.js';
import { groupBy, SINGLE_LINES } from '../../../packages/cli-kit/src/group-lines';
import { commandFor } from './program.js';
import { call, print } from './transport.js';
import { askYesNo } from '../../../packages/cli-kit/src/flags';
import { hasTerminal } from '../../../packages/cli-kit/src/prompt';
import { runSchema } from './schema.js';
import { explainPluginCommands } from './install.js';
import { registerConnectionCommands } from './connections.js';

const OLD_SPELLINGS = [
  ['--service-id', '--service'],
  ['--service-ids', '--services'],
  ['--database-id', '--database'],
  ['--database-ids', '--databases'],
  ['--input', '--input-data-type-id'],
  ['--output', '--output-data-type-id'],
] as const;

/**
 * `genara model …` edits the model of the project folder it runs in (or below): .genara/project.json says which project
 * and where it lives, local (the database of local-workspace, through `genara studio api`) or cloud (the platform, with
 * the login of `genara login`). --backend overrides where, --project which project.
 */
export function setup(program: Command): void {
  explainApply(program);
  registerConnectionCommands(program);
  explainPluginCommands(program);
  explainLanguage(program);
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
  acceptShortFields(program);
  // `genara model search order`: the word is what --q looks for.
  acceptWordAs(program, ['model', 'search'], '--q', 'word');
  // `save-canvas --version --elements …` took --elements as the version: an option word is no value.
  refuseOptionAsValue(program);
  // --service/--database everywhere since commander 0.15.0; old spellings still work, renamed before the check above.
  for (const [alias, long] of OLD_SPELLINGS) acceptOptionAlias(program, alias, long);
  defaultProject(program, state && backend ? projectOf(state, backend) : undefined);
  program.hook('preAction', (_program, action) => {
    named = projectKeyOf(action);
  });
  // `endpoints list` and the other commands of one service: without --service the error names the services there are.
  requireBeforeAction(program, '--service', (action) => explainMissingService(action.getOptionValue('project') as string | undefined));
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
  const send = async (request: ApiRequest): Promise<unknown> => {
    if (backend === undefined) throw noFolder();
    if (backend === 'local') {
      const answer = await local(request);
      return answersProjects(request.path) ? joinSlugs(answer, readSlugs(await local({ method: 'GET', path: '/project-local/slugs' }))) : answer;
    }
    const sent = await cloud(request);
    // A write that worked is not reported as failed because its slug could not be read.
    const complete = (): Promise<unknown> => completeProjects(requireCredentials(), sent).catch((error) => (request.method === 'GET' ? Promise.reject(error) : sent));
    const answer = answersProjects(request.path) ? await complete() : sent;
    if (!currentFlags().json && unnamedOwners(answer).some((id) => !owners.has(id))) await learnOwners(requireCredentials());
    return answer;
  };
  // A name works wherever an id is asked for: `--service orders`, `services get orders`.
  // A delete that others depend on asks once, in a terminal or with --yes, instead of three commands and a hash.
  const cascade = (request: ApiRequest) =>
    deleteAskingFirst(request, send, {
      yes: currentFlags().yes === true,
      interactive: hasTerminal() && !currentFlags().json,
      ask: (question) => askYesNo(question),
      say: (line) => process.stderr.write(`${line}\n`),
    });
  const list = (path: string): Promise<unknown> => send({ method: 'GET', path });
  setDefaultTransport(async (request) => sendWithNames(await expandShortForms(request, list, readPulledTable), list, cascade));
}

const DONE = { create: 'created', update: 'updated', connect: 'connected', disconnect: 'disconnected', delete: 'deleted', unchanged: 'unchanged' } as const;

/** A table as the last pull had it: its columns are what the database of the code holds. */
function readPulledTable(tableId: string): TableRow | undefined {
  const root = findProjectRoot(process.cwd());
  if (!root) return undefined;
  try {
    const spec = JSON.parse(readFileSync(path.join(root, STATE_DIR, 'spec.json'), 'utf8')) as { tables?: Record<string, TableRow> };
    return spec.tables?.[tableId];
  } catch {
    // Nothing is pulled yet.
    return undefined;
  }
}

/** Its name in the words of the model; a connection says by its ends what it is. */
const nameChange = ({ resource, name }: ApplyChange): string => (resource === 'connections' ? name : `${nameKind(resource)} ${name}`);

const formatDetails = ({ differences = [], hint }: ApplyChange): string[] => [...differences, ...(hint ? [hint] : [])].map((line) => `    ${line}`);

/** What an apply did as lines: one per entry, or for many one per kind with all their names; below an entry what differs in it. */
export function formatChanges(changes: ApplyChange[], isPlan = false): string[] {
  // A plan writes nothing, so it cannot tell an entry that stays the same from one that changes.
  const pickWord = ({ action }: ApplyChange): string => (!isPlan ? DONE[action] : action === 'update' ? 'there already' : `would ${action}`);
  const width = Math.max(0, ...changes.map((change) => pickWord(change).length));
  const buildHead = (change: ApplyChange, text: string): string => `  ${pickWord(change).padEnd(width)}  ${text}`;
  const isMany = changes.length > SINGLE_LINES;
  return [...groupBy(changes, (change) => `${change.action} ${change.resource}`).values()].flatMap((group) => {
    const single = group.filter((change) => !isMany || group.length === 1 || formatDetails(change).length > 0);
    const named = group.filter((change) => !single.includes(change));
    return [
      ...(named.length > 0 ? [buildHead(named[0]!, `${named[0]!.resource === 'connections' ? '' : `${nameKind(named[0]!.resource)} `}${named.map(({ name }) => name).join(', ')}`)] : []),
      ...single.flatMap((change) => [buildHead(change, change.line ?? nameChange(change)), ...formatDetails(change)]),
    ];
  });
}

/** Says of each change what it did; the entries it cannot read back stay without. */
async function explainChanges(rows: ReadonlyMap<ApplyChange, ChangedRow>, project: string): Promise<void> {
  if (rows.size === 0) return;
  const read = async (list: string): Promise<[string, Entry[]]> => {
    const answer = await call({ method: 'GET', path: `/project-service/${encodeURIComponent(project)}/${list}` }).catch(() => []);
    return [list, (Array.isArray(answer) ? answer : ((answer as { data?: Entry[] } | null)?.data ?? [])) as Entry[]];
  };
  describeChanges(rows, buildNames(Object.fromEntries(await Promise.all(NAMED_LISTS.map(read)))), readPulledTable);
}

/** The callers of what changed, some of them when there are many: their code was written against what it was before. */
export const formatAffected = (lines: string[], isPlan = false): string[] =>
  lines.length === 0
    ? []
    : [
        isPlan ? 'callers of what the file names:' : 'callers of what changed, look at their code:',
        ...lines.slice(0, SINGLE_LINES).map((line) => `  ${line}`),
        ...(lines.length > SINGLE_LINES ? [`  and ${lines.length - SINGLE_LINES} more: genara model impact <name> lists all`] : []),
      ];

/** Applies a model and says what changed, and who calls that. */
export async function applyAndPrint(model: ModelFile, project: string, plan: boolean): Promise<void> {
  const ids = new Map<ApplyChange, string>();
  const before = model.delete?.length ? await readTracer(project) : undefined;
  const rows = new Map<ApplyChange, ChangedRow>();
  const changes = await applyModel(model, project, call, { plan, ids, rows });
  await explainChanges(rows, project);
  const { affected, lines: calling } = await readAffected(changes, ids, project, before);
  if (currentFlags().json) return print({ plan, changes, affected });
  const written = changes.filter((change) => change.action !== 'unchanged');
  const same = changes.length - written.length;
  for (const line of [...formatChanges(written, plan), ...formatAffected(calling, plan)]) process.stdout.write(`${line}\n`);
  if (plan) {
    const there = written.filter((change) => change.action === 'update').length;
    process.stdout.write(`${written.length - there || 'nothing'} new, connected or deleted; ${there + same} there already, applying sets them to what the file says; nothing written (--plan)\n`);
    return;
  }
  process.stdout.write(`${written.length || 'nothing'} applied${same > 0 ? `, ${same} unchanged` : ''}\n`);
  if (written.length > 0) process.stdout.write('next: genara pull writes the code\n');
}

/** The file of an apply that names none. */
const MODEL_FILE = 'model.yaml';

export function pickModelFile(named: string | undefined): string {
  if (named !== undefined) return named;
  if (!existsSync(MODEL_FILE)) throw new CliError('usage', `no file named, and there is no ${MODEL_FILE} here`, `Name it: genara model apply <file>. \`genara model\` shows what it holds.`);
  return MODEL_FILE;
}

/** What the model has no place for: the form of the file, and -f, which names it as kubectl does. */
function explainApply(program: Command): void {
  commandFor(program, ['model', 'apply'])
    .addHelpText(
      'after',
      `
The file holds the lines of the language that \`genara model\` shows, as lists under add, connect, disconnect and delete.
What it does not name stays as it is; run it again after a change, it says what is new or different.
  ${FILE_EXAMPLE.replace(/\n/g, '\n  ')}

The longer form, which files from before that use and which may stand in the same file: each resource is a key with a list of entries, in the spelling of the commands (data-types or dataTypes). An entry that
exists by its name is changed, the others are created. Names work where ids are asked for. Run it again after a change:
it lists what is new or different and counts the rest as unchanged.

A thing that is stored and served over HTTP is one entry of resources. It stands for its table, its data types and the
endpoints to create, list, get, update and delete it:
  resources:
    - name: article
      fields:
        - title:STRING min=1 unique
        - authorId:STRING ref=authors filter
        - state:STRING default=draft readonly

An endpoint is closed until something may call it. callers says who: World is anyone, Signed in anyone signed in, else an
actor or another element. On a service it holds for its endpoints, on a resource or endpoint for that one. The services of
a database get a connection from each of their endpoints and functions. flow names the flow all these are drawn on; a
resource has one of its own name.

Example shop.yaml, with every part by itself:
  services:
    - name: orders
      baseUrl: /
      callers: [World]
      flow: ordering
  databases:
    - name: shop
      kind: relational
      services: [orders]
  tables:
    - name: customers
      columns:
        - id:uuid pk
        - email:text unique
    - name: orders
      columns:
        - id:uuid pk
        - customer_id:uuid ref=customers
        - note:text?
  data-types:
    - name: OrderInput
      fields:
        - customerId:STRING
        - note:STRING? max=200
    - name: Order
      fields:
        - id:STRING
        - customerId:STRING
        - note:STRING?
  endpoints:
    - {name: create order, method: POST, path: /orders, body: OrderInput, response: 201 Order}
    - {name: list orders, method: GET, path: /orders, response: '200 Order[]'}
    - {name: delete order, method: DELETE, path: '/orders/:id', response: 204}

  resources  name in the singular; path, unique: [a, b], list: page ({items, total}; else an array), without: [update, delete]
             a field is one of a data type, then: unique, ref=<table>, on-delete=cascade|set-null|restrict|no-action, default=, from=<old name>, filter (in the query of the
             list), fixed (no update of it), readonly (the service sets it), computed (in the answer, no column)
             an entry of the file with the name of a generated one replaces it
  databases  services: the services that read and write it
  tables     a column is name:type, ? for nullable, then pk, unique, ref=<table>, default=<value> or from=<old name>, whose rows it keeps
             types: text, uuid, integer, bigint, boolean, decimal, float8, timestamptz, date, jsonb, bytea
             a table with columns has the indexes and references the file lists: one taken out of it is removed
  data-types a field is name:TYPE, [] for a list, ? for optional, then rules: min=1 max=100 format=email pattern=^\\d+$
             types: STRING, INTEGER, DOUBLE, BOOLEAN, DATE or the name of a data type
  endpoints  body, query, params and headers name a data type; response is a status and a data type
             service is needed only when there is more than one; so is the database of a table
  Tables may also stand below their database and endpoints below their service. A key nothing reads is refused.

Examples:
  genara model apply shop.yaml
  genara model apply shop.yaml --plan`,
    )
    .option('-f, --file <path>', 'the file, as an option')
    .hook('preAction', (_program, command) => {
      command.processedArgs[0] ??= command.getOptionValue('file');
    });
}

const SCHEMA_HELP = `
The format of the model as the specification holds it (.genara/spec.json, genara render --spec): field names, types,
required fields, allowed values. A part kept by id (services, tables …) answers the schema of one entry.
\`genara model <noun> create --help\` names the options of a command; the server sets ids, project and timestamps.
Data types list their fields inline (--fields); one field is \`genara model schema fields\`.
To write a file for \`genara model apply\` this is not needed: its shorter forms are in \`genara model apply --help\`.

\`genara model schema spec\` is the whole file, as \`genara render --spec\` takes it.

Examples:
  genara model schema              the parts
  genara model schema spec         the whole specification file
  genara model schema tables       one table: columns, foreignKeys, indexes
  genara model schema endpoints`;

/** `genara model schema [part]`, offline: the spec library's schema, no project needed. */
function addSchemaCommand(program: Command): void {
  const model = program.commands.find((command) => command.name() === 'model') ?? program.command('model');
  model.addHelpText('after', '\nThe format of each part, with field names, types and allowed values: `genara model schema <part>`.');
  model
    .command('schema')
    .description('print the JSON Schema of a part of the model: services, endpoints, data-types, fields, tables …')
    .argument('[part]', 'a part of the specification, as the nouns name it, or spec for the whole file; none lists them')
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

/** The folder's project on a backend: its own when it lives there; on the other one the folder has none. */
export function projectOf(state: ProjectState, on: Backend): string | undefined {
  return backendOf(state) === on ? state.projectId : undefined;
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

/** The missing --service as an error that names the services of the project, which --service takes by name. */
export async function explainMissingService(project: string | undefined): Promise<CliError> {
  const message = 'required option --service not given';
  const answer = project === undefined ? undefined : await call({ method: 'GET', path: `/project-service/${encodeURIComponent(project)}/services` }).catch(() => undefined);
  const rows = Array.isArray(answer) ? answer : ((answer as { data?: unknown } | undefined)?.data ?? undefined);
  if (!Array.isArray(rows)) return new CliError('missing_value', message, 'Name the service with --service <name>; `genara model services list` shows them.');
  const names = rows.map((row) => (row as { name?: unknown }).name).filter((name): name is string => typeof name === 'string');
  if (names.length === 0) return new CliError('missing_value', message, 'This project has no services yet: `genara model services create --name orders` makes one.');
  return new CliError('missing_value', message, `The services of this project: ${names.join(', ')}. Name one: --service ${names[0]}.`);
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
