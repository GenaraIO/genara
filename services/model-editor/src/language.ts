import { CONNECTION_TARGETS, findUnfinishedIn, type ElementType } from '@genara-io/model';
import type { Command } from 'commander';
import { CliError } from '../../../packages/core/src/errors';
import { currentFlags } from '../../../packages/cli-kit/src/commander';
import type { ElementRef } from '../../../packages/cli-kit/src/names';
import { connect, disconnect } from './connections.js';
import { describeLanguage, FILE_EXAMPLE, findKind, KINDS, quoteWord, readConnect, writeThing, type Entry, type Lines, type Names } from './lines.js';
import { commandFor } from './program.js';
import { call, print } from './transport.js';

// The words of the model's language as commands: `genara model` shows the grammar and what the project still lacks, `add`,
// `connect`, `disconnect` and `delete` take one line, `show` prints the model as such lines.

const out = (text: string): void => {
  process.stdout.write(`${text}\n`);
};

type Row = Entry & { id: string };
type Connection = { from: ElementRef; to: ElementRef; access?: string };
export type StoredModel = { rows: Record<string, Row[]>; connections: Connection[] };

const rowsOf = (answer: unknown): Row[] => {
  const rows = Array.isArray(answer) ? answer : ((answer as { data?: unknown } | null)?.data ?? []);
  return (Array.isArray(rows) ? rows : []) as Row[];
};

/** Everything the lines can say, as the API lists it. */
export async function readStored(project: string): Promise<StoredModel> {
  const base = `/project-service/${encodeURIComponent(project)}`;
  const get = async (path: string): Promise<unknown> => call({ method: 'GET', path: `${base}/${path}` });
  const kinds = KINDS.filter((kind) => kind.write && kind.resource !== 'endpoints');
  const [lists, connections] = await Promise.all([Promise.all(kinds.map(async (kind) => [kind.resource, rowsOf(await get(kind.resource))] as const)), get('connections')]);
  const rows: Record<string, Row[]> = Object.fromEntries(lists);
  rows.endpoints = (await Promise.all(rows.services!.map(async (service) => rowsOf(await get(`services/${encodeURIComponent(service.id)}/endpoints`))))).flat();
  rows.actors = rows.actors!.filter((actor) => actor.builtIn !== true);
  return { rows, connections: rowsOf(connections) as unknown as Connection[] };
}

const LISTS: Record<ElementType, string> = { endpoint: 'endpoints', function: 'functions', event: 'events', cronJob: 'cron-jobs', database: 'databases', externalTool: 'external-tools', actor: 'actors' };

const namesOf = (rows: StoredModel['rows']): Names => {
  const byId = new Map(['services', 'databases', 'data-types', 'enums', 'tables'].flatMap((list) => (rows[list] ?? []).map((row) => [row.id, String(row.name)] as const)));
  return {
    nameOf: (id) => byId.get(String(id)),
    columnOf: (tableId, columnId) => ((rows.tables ?? []).find((table) => table.id === tableId)?.columns as { id: string; name: string }[] | undefined)?.find((column) => column.id === columnId)?.name,
  };
};

const keyOf = (ref: ElementRef): string => `${ref.type}:${ref.id}${ref.endpointKey ? `#${ref.endpointKey}` : ''}`;

// An endpoint and Signed in are read as one end without quotes.
const BARE_END = /^(?:\S+:)?[A-Z]+ \/\S*$|^signed in$/i;
const quoteEnd = (name: string): string => (BARE_END.test(name) ? name : quoteWord(name));

/** The connections as lines: those to or from everything a service has are one line that names the service. */
export function writeConnections({ rows, connections }: StoredModel): string[] {
  const elements = (Object.keys(LISTS) as ElementType[]).flatMap((type) => (rows[LISTS[type]] ?? []).map((row) => ({ key: `${type}:${row.id}`, type, row, label: type === 'endpoint' ? `${String(row.method)} ${String(row.path)}` : String(row.name) })));
  const services = new Map((rows.services ?? []).map((service) => [service.id, String(service.name)]));
  const content = new Map([...services.keys()].map((id) => [id, elements.filter(({ type, row }) => (type === 'endpoint' || type === 'function') && row.serviceId === id)]));
  const taken = [...elements.map(({ label }) => label), ...services.values()];
  const isAlone = (name: string): boolean => taken.filter((each) => each.toLowerCase() === name.toLowerCase()).length === 1;
  const nameEnd = (ref: ElementRef & { label?: string }): string => {
    const found = elements.find(({ key }) => key === `${ref.type}:${ref.id}`);
    const suffix = ref.endpointKey ? `#${ref.endpointKey}` : '';
    if (!found) return ref.label ?? ref.id;
    if (ref.type === 'endpoint' && !isAlone(found.label)) return `${services.get(String(found.row.serviceId))}:${found.label}`;
    // A database that shares its name with a service is still the one that is called.
    return `${isAlone(found.label) || (ref.type === 'database' && taken.filter((each) => each === found.label).length === 2 && [...services.values()].includes(found.label)) ? found.label : ref.id}${suffix}`;
  };
  type Line = { from: string; to: string; access: string; fromName: string; toName: string };
  let lines: Line[] = connections.map(({ from, to, access }) => ({ from: keyOf(from), to: keyOf(to), access: to.type === 'database' && access === 'read' ? 'read' : '', fromName: nameEnd(from), toName: nameEnd(to) }));
  const typeOf = (key: string): ElementType => key.split(':')[0] as ElementType;
  /** Replaces the lines that cover a whole service at one end by one line. */
  const fold = (end: 'from' | 'to', other: 'from' | 'to'): void => {
    for (const [id, name] of services) {
      const all = content.get(id)!;
      if (all.length === 0) continue;
      // An element of the service's name that the caller could reach as well would be meant instead.
      const rivals = elements.filter(({ label }) => label.toLowerCase() === name.toLowerCase()).map(({ type }) => type);
      const groups = Map.groupBy(lines.filter((line) => all.some(({ key }) => key === line[end])), (line) => `${line[other]}\n${line.access}`);
      for (const group of groups.values()) {
        const far = group[0]![other];
        if (end === 'to' && rivals.some((type) => CONNECTION_TARGETS[typeOf(far)].includes(type))) continue;
        // The other end itself is not missing; a cron job calls functions only, so it never calls all of a service with endpoints.
        const needed = all.filter(({ key }) => key !== far);
        const isPossible = ({ type }: { type: ElementType }): boolean => far.startsWith('service:') || (end === 'to' ? CONNECTION_TARGETS[typeOf(far)] : CONNECTION_TARGETS[type]).includes(end === 'to' ? type : typeOf(far));
        if (!needed.every((element) => isPossible(element) && group.some((line) => line[end] === element.key))) continue;
        lines = [...lines.filter((line) => !group.includes(line)), { ...group[0]!, [end]: `service:${id}`, [`${end}Name`]: name }];
      }
    }
  };
  fold('to', 'from');
  fold('from', 'to');
  return lines.map((line) => [quoteEnd(line.fromName), quoteEnd(line.toName), line.access].filter(Boolean).join(' '));
}

/** The things of the project as the words after `add`, and what no line can say in full. */
export function writeThings({ rows }: StoredModel, word?: string, name?: string): { lines: string[]; more: string[] } {
  const names = namesOf(rows);
  const more: string[] = [];
  const lines = KINDS.filter((kind) => kind.write && (word === undefined || kind.word === word)).flatMap((kind) =>
    (rows[kind.resource] ?? [])
      .filter((row) => name === undefined || [row.name, row.key, row.id, `${String(row.method)} ${String(row.path)}`].includes(name))
      .flatMap((row) => {
        if (!kind.hasMore?.(row)) return [writeThing(kind, row, names)!];
        more.push(`${kind.word} ${String(row.name)}`);
        return [];
      }),
  );
  return { lines, more };
}

// What YAML would read as something else than the text: a colon or hash with a space, or a quote at the start.
const NEEDS_QUOTES = /: | #|^['"]/;
const quoteYaml = (line: string): string => (NEEDS_QUOTES.test(line) ? `'${line.replace(/'/g, "''")}'` : line);

/** The model as a file `genara model apply` takes. */
export function formatFile(things: { lines: string[]; more: string[] }, connections: string[]): string {
  const block = (key: string, lines: string[]): string[] => (lines.length > 0 ? [`${key}:`, ...lines.map((line) => `  - ${quoteYaml(line)}`)] : []);
  const more = things.more.map((name) => `# ${name} says more than a line can: genara model ${findKind(name.split(' ')[0]).resource} get ${name.split(' ').slice(1).join(' ')} --details`);
  return [...block('add', things.lines), ...block('connect', connections), ...more].join('\n') || '# nothing in the model yet';
}

const count = (many: number, noun: string): string => `${many} ${many === 1 ? noun : noun.endsWith('y') ? `${noun.slice(0, -1)}ies` : `${noun}s`}`;
const COUNTED = [['services', 'service'], ['databases', 'database'], ['tables', 'table'], ['data-types', 'type'], ['endpoints', 'endpoint'], ['functions', 'function'], ['events', 'event']] as const;
const SHOWN = 6;

/** What the project has, and what it still lacks with the line that adds it. */
export function describeState(model: StoredModel): string {
  const { rows, connections } = model;
  const has = COUNTED.flatMap(([list, noun]) => (rows[list]?.length ? [count(rows[list].length, noun)] : []));
  if (has.length === 0) return 'This project is empty. Begin with: genara model add service <name> /';
  const byId = (list: string): Record<string, never> => Object.fromEntries((rows[list] ?? []).map((row) => [row.id, row])) as Record<string, never>;
  const unfinished = findUnfinishedIn({
    services: byId('services'), endpoints: byId('endpoints'), functions: byId('functions'), events: byId('events'), cronJobs: byId('cron-jobs'), databases: byId('databases'), externalTools: byId('external-tools'), actors: byId('actors'),
    connections: Object.fromEntries(connections.map((connection, index) => [String(index), connection])),
  });
  const services = rows.services!;
  const only = services.length === 1 ? String(services[0]!.name) : '<service>';
  const missing: [what: string, line: string][] = [];
  const closed = new Set([...unfinished].filter(([, reason]) => reason === 'endpoint').map(([key]) => key.slice('endpoint:'.length)));
  for (const service of services) {
    const name = quoteWord(String(service.name));
    const endpoints = rows.endpoints!.filter((endpoint) => endpoint.serviceId === service.id);
    const shut = endpoints.filter((endpoint) => closed.has(endpoint.id));
    if (unfinished.has(`service:${service.id}`)) missing.push([`${name} has no endpoint`, `add endpoint ${name} GET /<path> 200 <type>`]);
    else if (shut.length > 0 && shut.length === endpoints.length) missing.push([`nothing may call ${name}`, `connect World ${name}`]);
    else for (const endpoint of shut) missing.push([`nothing may call ${String(endpoint.method)} ${String(endpoint.path)}`, `connect World '${String(endpoint.method)} ${String(endpoint.path)}'`]);
  }
  const say: Record<string, [list: string, what: (name: string) => string, line: (name: string) => string]> = {
    database: ['databases', (name) => `nothing uses the database ${name}`, (name) => `connect ${only} ${name}`],
    function: ['functions', (name) => `nothing calls ${name}`, (name) => `connect '<method> <path>' ${name}`],
    actor: ['actors', (name) => `${name} may call nothing`, (name) => `connect ${name} ${only}`],
    cronJob: ['cron-jobs', (name) => `${name} starts nothing`, (name) => `connect ${name} <function>`],
    event: ['events', (name) => `${name} is neither sent nor received`, (name) => `connect '<method> <path>' ${name}`],
    unheard: ['events', (name) => `nothing receives ${name}`, (name) => `connect ${name} <function>`],
    unsent: ['events', (name) => `nothing sends ${name}`, (name) => `connect '<method> <path>' ${name}`],
    externalTool: ['external-tools', (name) => `nothing uses ${name}`, (name) => `connect '<method> <path>' ${name}`],
  };
  for (const [key, reason] of unfinished) {
    const text = say[reason];
    if (!text) continue;
    const name = quoteWord(String(rows[text[0]]!.find((row) => key.endsWith(`:${row.id}`))?.name));
    missing.push([text[1](name), text[2](name)]);
  }
  const width = Math.max(0, ...missing.slice(0, SHOWN).map(([what]) => what.length));
  const lines = missing.slice(0, SHOWN).map(([what, line]) => `  ${what.padEnd(width)}  genara model ${line}`);
  const more = missing.length > SHOWN ? [`  and ${missing.length - SHOWN} more`] : [];
  return [`This project: ${has.join(', ')}, ${count(connections.length, 'connection')}. \`genara model show\` prints them.`, ...(missing.length > 0 ? ['Missing:', ...lines, ...more] : ['Nothing is missing. `genara pull` writes the code.'])].join('\n');
}

const HOW = `The model of this project in lines. The same lines are commands and the entries of a file:
  genara model add service orders /          one line; in a shell put a field with its rules, or with ? or [ ], in quotes
  genara model apply model.yaml              many at once; what the file does not name stays as it is
    ${FILE_EXAMPLE.replace(/\n/g, '\n    ')}
  genara pull                                writes the code
The project is the one of the folder; --project <name> names another.
`;

const MORE = `More for each part (genara model <part> --help): list, get, update and what a line does not say.
  `;

/** The commands that are not the language, on a few lines. */
const listOthers = (model: Command): string => model.commands.map((command) => command.name()).filter((name) => !['apply', 'add', 'connect', 'disconnect', 'delete', 'show', 'help'].includes(name)).join(', ');

export const describeModel = (model: Command): string => `${HOW}\n${describeLanguage()}\n\n${MORE}${listOthers(model)}`;

type Apply = (lines: Lines, project: string, plan: boolean) => Promise<void>;

export function registerLanguage(program: Command, apply: Apply): void {
  const model = commandFor(program, ['model']);
  const word = (name: string, description: string): Command => commandFor(program, ['model', name]).description(description).requiredOption('--project <project>', 'id of the project');
  const change = (name: 'add' | 'delete', description: string, rule: string, help: string): Command =>
    word(name, description)
      .argument('<line...>', rule)
      .option('--plan', 'show what would change and write nothing')
      .addHelpText('after', `\n${help}\n\n\`genara model\` shows the whole language.`)
      .action((line: string[], options: { project: string; plan?: boolean }) => apply({ [name]: [line] }, options.project, options.plan === true));
  const width = Math.max(...KINDS.map((kind) => kind.word.length));
  change('add', 'make a thing, or change the one of its name to what the line says', 'the kind of thing and what it is', `The kinds:\n${KINDS.map((kind) => `  ${kind.word.padEnd(width)} ${kind.rule}`).join('\n')}\n\nExamples:\n${KINDS.map((kind) => `  genara model add ${quoteFields(kind.example)}`).join('\n')}`);
  change('delete', 'delete a thing by its kind and name', 'the kind and the name', 'Examples:\n  genara model delete type Payment\n  genara model delete endpoint GET /orders/:id\n\nWhat others use is deleted with them only after a question (--yes accepts).');
  word('connect', 'let the first call, read or write the second; a service stands for all its endpoints and functions')
    .argument('<end...>', 'what calls and what it calls, then read for a database it only reads')
    .option('--flow <flow>', 'a flow to draw it on too; one that is not there is made')
    .addHelpText('after', '\nWorld is anyone, Signed in anyone signed in; an endpoint is its method and path.\n\nExamples:\n  genara model connect World orders\n  genara model connect orders shop\n  genara model connect reports shop read\n  genara model connect POST /orders stripe')
    .action(async (words: string[], options: { project: string; flow?: string }) => {
      const { from, to, access, flow } = readConnect(words);
      await connect(from, to, { project: options.project, access, flow: options.flow ?? flow });
    });
  word('disconnect', 'take the access of the first to the second away')
    .argument('<end...>', 'what calls and what it called')
    .action(async (words: string[], options: { project: string }) => {
      const { from, to } = readConnect(words);
      await disconnect(from, to, { project: options.project });
    });
  word('show', 'print the model as lines, a file that apply takes')
    .argument('[kind]', `only one kind: ${KINDS.filter((kind) => kind.write).map((kind) => kind.word).join(', ')}`)
    .argument('[name...]', 'only the thing of this name')
    .action(async (kind: string | undefined, name: string[], options: { project: string }) => {
      const wanted = kind === undefined ? undefined : findKind(kind).word;
      const stored = await readStored(options.project);
      const things = writeThings(stored, wanted, name.length > 0 ? name.join(' ') : undefined);
      if (name.length > 0 && things.lines.length + things.more.length === 0) throw new CliError('not_found', `no ${wanted} ${name.join(' ')}`, `\`genara model show ${wanted}\` lists them.`);
      const connections = wanted === undefined ? writeConnections(stored) : [];
      if (currentFlags().json) return print({ add: things.lines, connect: connections, more: things.more });
      out(formatFile(things, connections));
    });
  model.helpInformation = () => `${describeModel(model)}\n`;
  model.allowExcessArguments(true).action(async () => {
    // A word that is no command lands here as well.
    const [unknown] = model.args;
    if (unknown !== undefined) return (model as unknown as { unknownCommand: () => void }).unknownCommand();
    out(describeModel(model));
    const project = commandFor(program, ['model', 'show']).getOptionValue('project') as string | undefined;
    // Outside a project folder, or on a platform that knows no connections yet, the language is the whole answer.
    const state = project === undefined ? undefined : await readStored(project).then(describeState, () => undefined);
    if (state) out(`\n${state}`);
  });
}

/** The words of an example as a shell takes them: a field with its rules, a ? or a [ in quotes. */
export const quoteFields = (example: string): string =>
  example
    .split('  ')
    .map((part, index) => {
      if (index > 0) return /[\s?[]/.test(part) ? `'${part}'` : part;
      // The first field stands behind the kind and the name: from its colon's word to the end of the part.
      const field = /^(.*?\s)([\w$]+:[A-Za-z].*)$/.exec(part);
      return field ? `${field[1]}${/[\s?[]/.test(field[2]!) ? `'${field[2]}'` : field[2]}` : part.replace(/\S*\[\]\S*/g, "'$&'");
    })
    .join(' ');
