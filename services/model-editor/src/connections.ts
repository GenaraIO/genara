import { Command } from 'commander';
import { CliError } from '../../../packages/core/src/errors';
import { currentFlags } from '../../../packages/cli-kit/src/commander';
import { sendAskingFirst, type CascadeDeps } from '../../../packages/cli-kit/src/cascade';
import { askYesNo } from '../../../packages/cli-kit/src/flags';
import { hasTerminal } from '../../../packages/cli-kit/src/prompt';
import { pairAllowed } from '@genara-io/model';
import { ElementResolver, type ElementRef, type End, type Recognized } from '../../../packages/cli-kit/src/names';
import { commandFor } from './program.js';
import { call, print } from './transport.js';

// The words of the one graph that holds all access: `genara model connections <caller> <callee>` grants, `connections
// delete` takes away, `flows add|remove` draws on a flow or takes off it. An end is an id, `GET /books` or a name; a
// service stands for every endpoint and function it has. A --flow that names no flow makes it.

type View = { label?: string };
type ConnectionView = { id: string; from: View & ElementRef; to: View & ElementRef; access?: string; flows?: { id: string; name: string }[] };
type Row = { id: string; name?: string };

const projectPath = (project: string): string => `/project-service/${encodeURIComponent(project)}`;
const say = (line: string): void => {
  if (!currentFlags().quiet) process.stderr.write(`${line}\n`);
};
const out = (line: string): void => {
  process.stdout.write(`${line}\n`);
};

const deps = (): CascadeDeps => ({
  yes: currentFlags().yes === true,
  interactive: hasTerminal() && !currentFlags().json,
  ask: (question) => askYesNo(question),
  say,
});

const rowsOf = (answer: unknown): Row[] => {
  const rows = Array.isArray(answer) ? answer : ((answer as { data?: unknown } | null)?.data ?? []);
  return (Array.isArray(rows) ? rows : []).filter((row): row is Row => typeof (row as Row)?.id === 'string');
};

const element = (recognized: Recognized, typed: string): ElementRef => {
  if (recognized.kind === 'element') return recognized.ref;
  if (recognized.kind === 'service') throw new CliError('usage', `${typed} is a service, and a service is no end of a connection`, `Connect to one of its endpoints or functions, or to all of them with --all.`);
  throw new CliError('usage', `${typed} is a connection, not one of its ends`);
};

/** The flow a --flow names, by id or name; a name no flow has makes the flow, and says so. */
export async function ensureFlow(project: string, typed: string): Promise<string> {
  const base = projectPath(project);
  const flows = rowsOf(await call({ method: 'GET', path: `${base}/flows` }));
  const found = flows.find((flow) => flow.id === typed) ?? flows.find((flow) => flow.name === typed) ?? flows.find((flow) => flow.name?.toLowerCase() === typed.toLowerCase());
  if (found) return found.id;
  const made = (await call({ method: 'POST', path: `${base}/flows`, body: { name: typed } })) as Row;
  say(`created flow "${typed}"`);
  return made.id;
}

/** The existing flow a typed name or id names; refused when there is none. */
async function findFlow(project: string, typed: string): Promise<Row> {
  const flows = rowsOf(await call({ method: 'GET', path: `${projectPath(project)}/flows` }));
  const found = flows.find((flow) => flow.id === typed) ?? flows.find((flow) => flow.name === typed) ?? flows.find((flow) => flow.name?.toLowerCase() === typed.toLowerCase());
  if (!found) throw new CliError('not_found', `no flow called "${typed}"`, flows.length > 0 ? `The flows: ${flows.map((flow) => flow.name).join(', ')}.` : 'This project has no flows yet.');
  return found;
}

const sameRef = (left: ElementRef, right: ElementRef): boolean => left.type === right.type && left.id === right.id && (left.endpointKey ?? '') === (right.endpointKey ?? '');

/** The connection between two ends, either way round (a one-way pair is stored turned). */
async function findConnection(project: string, from: ElementRef, to: ElementRef, labels: [string, string], flowId?: string): Promise<ConnectionView> {
  const query: Record<string, unknown> = { of: from.id, ...(flowId ? { flow: flowId } : {}) };
  const rows = (await call({ method: 'GET', path: `${projectPath(project)}/connections`, query })) as ConnectionView[];
  const found = (Array.isArray(rows) ? rows : []).find((row) => (sameRef(row.from, from) && sameRef(row.to, to)) || (sameRef(row.from, to) && sameRef(row.to, from)));
  if (!found) throw new CliError('not_found', `no connection from ${labels[0]} to ${labels[1]}${flowId ? ' on that flow' : ''}`, '`genara model connections list --of <element>` lists its connections.');
  return found;
}

// Toward a database a connection reads or writes; none named is readwrite, as the spec reads it.
const accessOf = (view: ConnectionView): string | undefined => view.access ?? (view.to.type === 'database' ? 'readwrite' : undefined);
const line = (view: ConnectionView): string => `${view.from.label ?? view.from.id} → ${view.to.label ?? view.to.id}${accessOf(view) ? ` (${accessOf(view)})` : ''}`;

export type ConnectOptions = { project: string; access?: string; flow?: string; all?: boolean };

/** The service a typed caller names, with every endpoint and function it has; undefined when it names something else. */
async function readCallerService(resolver: ElementResolver, caller: string): Promise<{ label: string; ends: ElementRef[] } | undefined> {
  const found = await resolver.recognize(caller, { service: 'only' }).catch((error: unknown) => {
    if (error instanceof CliError && error.code === 'not_found') return undefined;
    throw error;
  });
  if (found?.kind !== 'service') return undefined;
  const ends = (await resolver.listEnds(caller)).map(({ ref }) => ref);
  if (ends.length === 0) throw new CliError('usage', `${found.label} has no endpoint or function, so it calls nothing`, `Give it one first: genara model endpoints create --service ${found.label} …`);
  return { label: found.label, ends };
}

/** `connections <service> <callee> --all`: every endpoint and function of the service gets its connection. */
async function connectService(service: { label: string; ends: ElementRef[] }, to: ElementRef, callee: string, options: ConnectOptions): Promise<void> {
  const base = projectPath(options.project);
  const flowId = options.flow ? await ensureFlow(options.project, options.flow) : undefined;
  const connections: ConnectionView[] = [];
  let created = 0;
  for (const from of service.ends) {
    if (from.id === to.id) continue;
    const answer = (await call({ method: 'POST', path: `${base}/connections`, body: { from, to, ...(options.access ? { access: options.access } : {}), ...(flowId ? { flowId } : {}) } })) as { connection: ConnectionView; created: boolean };
    connections.push(answer.connection);
    if (answer.created) created += 1;
  }
  const existing = connections.length - created;
  if (currentFlags().json) return print({ created, existing, connections });
  out(`connected all of ${service.label} with ${callee}: ${created} connection${created === 1 ? '' : 's'} made, ${existing} there already`);
}

/** The pairs two ends stand for, without an element and itself and without what cannot be connected. */
export function listPairs(caller: End, callee: End): { from: ElementRef; to: ElementRef }[] {
  const empty = [caller, callee].find((end) => end.ends.length === 0);
  if (empty) throw new CliError('usage', `service ${empty.label} has no endpoint or function yet, so there is nothing to connect`, `Give it one first: genara model add endpoint ${empty.label} GET /<path> 200 <type>`);
  const pairs = caller.ends.flatMap(({ ref: from }) => callee.ends.filter(({ ref: to }) => (from.type !== to.type || from.id !== to.id) && (pairAllowed(from.type, to.type) || pairAllowed(to.type, from.type))).map(({ ref: to }) => ({ from, to })));
  // One pair that cannot be is refused by the API, which says why.
  return pairs.length > 0 || caller.service || callee.service ? pairs : [{ from: caller.ends[0]!.ref, to: callee.ends[0]!.ref }];
}

/** Two ends of which one is a service: a connection from everything it has, or to it. */
async function connectEnds(caller: End, callee: End, options: ConnectOptions): Promise<void> {
  const base = projectPath(options.project);
  const pairs = listPairs(caller, callee);
  if (options.access !== undefined && callee.ends.some(({ ref }) => ref.type !== 'database')) throw new CliError('usage', `${callee.label} is no database, so there is nothing to ${options.access}`, 'read and readwrite go with a database only.');
  const flow = options.flow ? { flowId: await ensureFlow(options.project, options.flow) } : {};
  let created = 0;
  let existing = 0;
  if (callee.service) {
    // The API connects one caller with a whole service in one call.
    for (const from of new Map(pairs.map((pair) => [pair.from.id, pair.from])).values()) {
      const answer = (await call({ method: 'POST', path: `${base}/connections/grant-all`, body: { from, serviceId: callee.service, ...flow } })) as { created: number; existing: number };
      created += answer.created;
      existing += answer.existing;
    }
  } else {
    for (const { from, to } of pairs) {
      const answer = (await call({ method: 'POST', path: `${base}/connections`, body: { from, to, ...(options.access ? { access: options.access } : {}), ...flow } })) as { created: boolean };
      if (answer.created) created += 1;
      else existing += 1;
    }
  }
  if (currentFlags().json) return print({ created, existing });
  out(`${created > 0 ? 'connected' : 'already connected'} ${caller.label} with ${callee.label}: ${created} connection${created === 1 ? '' : 's'} made, ${existing} there already`);
}

/** `connections <a> <b>`: grants a its call of b; with --all a service at either end stands for all its endpoints and functions. */
export async function connect(caller: string, callee: string, options: ConnectOptions): Promise<void> {
  const base = projectPath(options.project);
  const resolver = new ElementResolver(base, (path) => call({ method: 'GET', path }));
  if (options.access !== undefined && !['read', 'readwrite'].includes(options.access)) throw new CliError('usage', `--access is ${options.access}`, 'It is read or readwrite, and only toward a database.');
  const calling = options.all ? await readCallerService(resolver, caller) : undefined;
  if (calling) return connectService(calling, element(await resolver.recognize(callee, { service: 'refused' }), callee), callee, options);
  if (!options.all) {
    const [left, right] = await resolver.readEnds(caller, callee);
    if (left.service || right.service) return connectEnds(left, right, options);
    return connectElements(left.ends[0]!.ref, right.ends[0]!.ref, options);
  }
  const from = element(await resolver.recognize(caller, { service: 'refused' }), caller);
  {
    const service = await resolver.recognize(callee, { service: 'only' });
    if (options.access !== undefined) throw new CliError('usage', '--access goes with a database, not with --all', 'With --all the caller gets the endpoints and functions of the service.');
    const flowId = options.flow ? await ensureFlow(options.project, options.flow) : undefined;
    const answer = (await call({ method: 'POST', path: `${base}/connections/grant-all`, body: { from, serviceId: service.id, ...(flowId ? { flowId } : {}) } })) as { created: number; existing: number; connections: ConnectionView[] };
    if (currentFlags().json) return print(answer);
    out(`${caller} may call all of ${service.kind === 'service' ? service.label : callee}: ${answer.created} connection${answer.created === 1 ? '' : 's'} made, ${answer.existing} there already`);
  }
}

async function connectElements(from: ElementRef, to: ElementRef, options: ConnectOptions): Promise<void> {
  const base = projectPath(options.project);
  const flowId = options.flow ? await ensureFlow(options.project, options.flow) : undefined;
  const answer = (await call({ method: 'POST', path: `${base}/connections`, body: { from, to, ...(options.access ? { access: options.access } : {}), ...(flowId ? { flowId } : {}) } })) as { connection: ConnectionView; created: boolean };
  if (currentFlags().json) return print(answer);
  const flows = answer.connection.flows?.length ? `, in ${answer.connection.flows.map((flow) => flow.name).join(', ')}` : '';
  out(`${answer.created ? 'connected' : 'already connected'} ${line(answer.connection)}${flows}  ${answer.connection.id}`);
}

/** `connections delete <id> | <a> <b> | <a> <service> --all`: what flows draw goes off them, asked first. */
export async function disconnect(first: string, second: string | undefined, options: { project: string; all?: boolean }): Promise<void> {
  const base = projectPath(options.project);
  const resolver = new ElementResolver(base, (path) => call({ method: 'GET', path }));
  if (second === undefined) {
    const recognized = await resolver.recognize(first, { connection: true });
    if (recognized.kind !== 'connection') throw new CliError('usage', `${first} is no connection`, 'Name the connection by its id (cn_…), or by its two ends: genara model connections delete <caller> <callee>.');
    const answer = await call({ method: 'DELETE', path: `${base}/connections/${encodeURIComponent(recognized.id)}`, query: {} });
    if (currentFlags().json) return print(answer);
    out(`deleted connection ${recognized.id}`);
    return;
  }
  const calling = options.all ? await readCallerService(resolver, first) : undefined;
  if (calling) {
    const to = element(await resolver.recognize(second, { service: 'refused' }), second);
    const ids = new Set(calling.ends.map((end) => end.id));
    const rows = (await call({ method: 'GET', path: `${base}/connections`, query: { of: to.id } })) as ConnectionView[];
    const remove = rows.filter((row) => ids.has(row.from.id) && sameRef(row.to, to)).map((row) => row.id);
    const answer = remove.length === 0 ? { removed: 0 } : ((await sendAskingFirst({ method: 'POST', path: `${base}/connections/set-many`, body: { set: [], remove }, query: {} }, call, deps(), {
      doing: `These flows draw connections of ${first} to ${second}; they go off them`,
      done: 'Took them off the flows.',
    })) as { removed: number });
    if (currentFlags().json) return print(answer);
    out(`all of ${calling.label} is off ${second}: ${answer.removed} connection${answer.removed === 1 ? '' : 's'} deleted`);
    return;
  }
  if (!options.all) {
    const [left, right] = await resolver.readEnds(first, second);
    if (left.service || right.service) return disconnectEnds(base, left, right);
    const found = await findConnection(options.project, left.ends[0]!.ref, right.ends[0]!.ref, [first, second]);
    const answer = await call({ method: 'DELETE', path: `${base}/connections/${encodeURIComponent(found.id)}`, query: {} });
    if (currentFlags().json) return print(answer);
    out(`deleted ${line(found)}  ${found.id}`);
    return;
  }
  const from = element(await resolver.recognize(first, { service: 'refused' }), first);
  {
    const service = await resolver.recognize(second, { service: 'only' });
    const answer = (await sendAskingFirst({ method: 'POST', path: `${base}/connections/revoke-all`, body: { from, serviceId: service.id }, query: {} }, call, deps(), {
      doing: `These flows draw connections of ${first} to ${second}; they go off them`,
      done: 'Took them off the flows.',
    })) as { removed: number };
    if (currentFlags().json) return print(answer);
    out(`${first} may no longer call ${second}: ${answer.removed} connection${answer.removed === 1 ? '' : 's'} deleted`);
  }
}

/** The ids of the stored connections between two ends, either way round. */
export function findBetween(rows: { id: string; from: ElementRef; to: ElementRef }[], left: End, right: End): string[] {
  const [callers, callees] = [left, right].map((end) => new Set(end.ends.map(({ ref }) => `${ref.type}:${ref.id}`))) as [Set<string>, Set<string>];
  const holds = (ends: Set<string>, ref: ElementRef): boolean => ends.has(`${ref.type}:${ref.id}`);
  return rows.filter(({ from, to }) => (holds(callers, from) && holds(callees, to)) || (!left.service && !right.service && holds(callers, to) && holds(callees, from))).map((row) => row.id);
}

async function disconnectEnds(base: string, left: End, right: End): Promise<void> {
  const rows = (await call({ method: 'GET', path: `${base}/connections`, query: {} })) as ConnectionView[];
  const remove = findBetween(rows, left, right);
  const answer = remove.length === 0 ? { removed: 0 } : ((await sendAskingFirst({ method: 'POST', path: `${base}/connections/set-many`, body: { set: [], remove }, query: {} }, call, deps(), {
    doing: `These flows draw connections of ${left.label} to ${right.label}; they go off them`,
    done: 'Took them off the flows.',
  })) as { removed: number });
  if (currentFlags().json) return print(answer);
  out(`disconnected ${left.label} from ${right.label}: ${answer.removed} connection${answer.removed === 1 ? '' : 's'} deleted`);
}

/** `flows add <flow> <a> <b>` or `<flow> <connection id>`: draws the connection, made when new; the flow too. */
export async function drawOnFlow(flow: string, first: string, second: string | undefined, options: { project: string }): Promise<void> {
  // Two ends are a connection made or found, and drawn on the flow, in one call.
  if (second !== undefined) return connect(first, second, { project: options.project, flow });
  const base = projectPath(options.project);
  const resolver = new ElementResolver(base, (path) => call({ method: 'GET', path }));
  const recognized = await resolver.recognize(first, { connection: true });
  if (recognized.kind !== 'connection') throw new CliError('usage', 'one end alone draws nothing', 'Name both ends: genara model flows add <flow> <caller> <callee>, or the connection by its id.');
  const flowId = await ensureFlow(options.project, flow);
  const answer = await call({ method: 'POST', path: `${base}/flows/${encodeURIComponent(flowId)}/connections`, body: { connectionId: recognized.id } });
  if (currentFlags().json) return print(answer);
  out(`drew ${recognized.id} on ${flow}`);
}

/** `flows remove <flow> <a> <b>` or `<flow> <connection id>`: off the flow; the connection and its access stay. */
export async function eraseFromFlow(flow: string, first: string, second: string | undefined, options: { project: string }): Promise<void> {
  const base = projectPath(options.project);
  const resolver = new ElementResolver(base, (path) => call({ method: 'GET', path }));
  const found = await findFlow(options.project, flow);
  let connectionId: string;
  if (second === undefined) {
    const recognized = await resolver.recognize(first, { connection: true });
    if (recognized.kind !== 'connection') throw new CliError('usage', `one end alone names no connection`, 'Name both ends, or the connection by its id.');
    connectionId = recognized.id;
  } else {
    const from = element(await resolver.recognize(first, { service: 'refused' }), first);
    const to = element(await resolver.recognize(second, { service: 'refused' }), second);
    connectionId = (await findConnection(options.project, from, to, [first, second], found.id)).id;
  }
  const answer = await call({ method: 'DELETE', path: `${base}/flows/${encodeURIComponent(found.id)}/connections/${encodeURIComponent(connectionId)}` });
  if (currentFlags().json) return print(answer);
  out(`took ${second === undefined ? first : `${first} → ${second}`} off ${found.name ?? flow}; the connection stays`);
}

const ENDS_HELP = `
An end is an id, an endpoint as 'GET /books' (or 'shop:GET /books' where two services have it), or the name of a
function, event, cron job, database, tool (stripe#charges for one of its endpoints) or actor. World is anyone,
Signed in anyone signed in; other actors are roles (genara model actors create --name admin).
A service stands for every endpoint and function it has now, as caller or as callee. Where an element has the same
name, --all says that the service is meant.`;

/** The hand-written words: they come before --project gets its default, so they get it too. */
export function registerConnectionCommands(program: Command): void {
  commandFor(program, ['model', 'connections']).description('the connections, the only thing that grants access: create (the default word), list, get, delete, can-delete');
  // The default word: `connections <caller> <callee>` is `connections create <caller> <callee>`. The group itself has no
  // options, so those of list, get and the others stay theirs.
  const create = new Command('create')
    .description('connect a caller to what it calls, reads or writes; the default word of connections')
    .argument('[caller]', 'what calls: an endpoint, function, event, cron job or actor')
    .argument('[callee]', 'what it calls, reads or writes')
    .requiredOption('--project <project>', 'id of the project')
    .option('--access <level>', 'read or readwrite, toward a database; a connection that exists is only raised')
    .option('--flow <flow>', 'id or name of a flow to draw it on too; a name no flow has makes the flow')
    .option('--all', 'every endpoint and function of the service named as caller or callee')
    .addHelpText(
      'after',
      `${ENDS_HELP}

Examples:
  genara model connect World orders
  genara model connections 'POST /books' shop --access readwrite --flow 'create book'
  genara model connections World 'GET /books' --flow browse
  genara model connections orders shop --flow ordering
  genara model connections list --unflowed
  genara model connections delete 'POST /books' shop`,
    )
    .action(async (caller: string | undefined, callee: string | undefined, options: ConnectOptions, command: Command) => {
      if (caller === undefined) return command.parent!.help();
      if (callee === undefined) throw new CliError('missing_value', `what does ${caller} call?`, `Name both ends: genara model connections ${caller.includes(' ') ? `'${caller}'` : caller} <callee>.`);
      await connect(caller, callee, options);
    });
  commandFor(program, ['model', 'connections']).addCommand(create, { isDefault: true });
  commandFor(program, ['model', 'connections', 'delete'])
    .description('delete a connection, by its id or its two ends; a service stands for all it has')
    .argument('<connection-or-caller>', 'the id of the connection, or its caller')
    .argument('[callee]', 'what the caller calls')
    .requiredOption('--project <project>', 'id of the project')
    .option('--all', 'every connection of the caller to an endpoint or function of the service')
    .addHelpText('after', '\nIts access ends. Flows that draw it lose the edge; the command asks first (--yes accepts). The change goes into the project history, so you can restore it.')
    .action((first: string, second: string | undefined, options: { project: string; all?: boolean }) => disconnect(first, second, options));
  commandFor(program, ['model', 'flows']).description('the flows, views that draw connections: list, create, get, update, delete, add, remove, get-canvas, save-canvas, layout, palette');
  commandFor(program, ['model', 'flows', 'add'])
    .description('draw a connection on a flow, made when it is new; a name no flow has makes the flow')
    .argument('<flow>', 'id or name of the flow')
    .argument('<caller-or-connection>', 'the caller, or the id of a connection')
    .argument('[callee]', 'what the caller calls')
    .requiredOption('--project <project>', 'id of the project')
    .addHelpText('after', `${ENDS_HELP}\n\nExample:\n  genara model flows add checkout 'POST /orders' createOrder`)
    .action((flow: string, first: string, second: string | undefined, options: { project: string }) => drawOnFlow(flow, first, second, options));
  commandFor(program, ['model', 'flows', 'remove'])
    .description('take a connection off a flow; the connection and its access stay')
    .argument('<flow>', 'id or name of the flow')
    .argument('<caller-or-connection>', 'the caller, or the id of a connection')
    .argument('[callee]', 'what the caller calls')
    .requiredOption('--project <project>', 'id of the project')
    .action((flow: string, first: string, second: string | undefined, options: { project: string }) => eraseFromFlow(flow, first, second, options));
}
