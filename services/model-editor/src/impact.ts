import type { ElementType } from '@genara-io/model';
import { CliError } from '../../../packages/core/src/errors';
import { currentFlags } from '../../../packages/cli-kit/src/commander';
import { rankByName } from '../../../packages/cli-kit/src/names';
import type { ApplyChange } from './apply.js';
import { LISTS, readStored, type StoredModel } from './language.js';
import { KINDS, readKind, TYPE_KEYS, type Entry } from './lines.js';
import { call, print } from './transport.js';

// `genara model impact Loan`: who has to look again when one thing of the model changes. What names it comes first, then
// what calls one of those, then everything behind. A thing is listed once, at the place nearest to the change.

/** Why a thing is hit: it `calls`, `uses` … one that changed. `where` says at which of its parts. */
export type Reason = { does: string; of: string; where?: string };
export type Hit = { kind: string; id: string; name: string; service?: string; reasons: Reason[] };
export type Impact = { kind: string; id: string; name: string; users: Hit[]; callers: Hit[]; indirect: Hit[] };

/** `isCall`: a connection. `isNear`: matters to a change of `used` itself, not to one that only reached it. */
type Use = { user: string; used: string; does: string; where?: string; isCall?: boolean; isNear?: boolean };
type Thing = { key: string; resource: string; kind: string; id: string; name: string; service?: string; row: Entry };

const keyOf = (resource: string, id: unknown): string => `${resource}:${String(id)}`;
const listOf = (value: unknown): Entry[] => (Array.isArray(value) ? (value as Entry[]) : []);

// What the lines have no word for.
const MORE_KINDS: Record<string, string> = { collections: 'collection', 'rule-sets': 'rule-set' };

/** The stored model with what its lines leave out and a type or enum may still reach. */
export async function readWhole(project: string): Promise<StoredModel> {
  const list = async (resource: string): Promise<Entry[]> => {
    const answer = await call({ method: 'GET', path: `/project-service/${encodeURIComponent(project)}/${resource}` });
    return listOf(Array.isArray(answer) ? answer : (answer as { data?: unknown } | null)?.data);
  };
  const [stored, ...more] = await Promise.all([readStored(project), ...Object.keys(MORE_KINDS).map(list)]);
  return { ...stored, rows: { ...stored.rows, ...Object.fromEntries(Object.keys(MORE_KINDS).map((resource, index) => [resource, more[index] as StoredModel['rows'][string]])) } };
}

/** Everything of the model by its key. With several services an endpoint or function carries the name of its own. */
function listThings({ rows, connections }: StoredModel): Map<string, Thing> {
  const services = new Map((rows.services ?? []).map((service) => [service.id, String(service.name)]));
  const kinds = [...KINDS.filter((kind) => kind.write).map((kind) => [kind.resource, kind.word]), ...Object.entries(MORE_KINDS)] as [resource: string, kind: string][];
  const things = kinds.flatMap(([resource, kind]) =>
    (rows[resource] ?? []).map((row): Thing => {
      const service = resource === 'endpoints' || resource === 'functions' ? services.get(String(row.serviceId)) : undefined;
      const name = resource === 'endpoints' ? `${String(row.method)} ${String(row.path)}` : String(row.name ?? row.key);
      return { key: keyOf(resource, row.id), resource, kind, id: row.id, name: service && services.size > 1 ? `${service}:${name}` : name, ...(service ? { service } : {}), row };
    }),
  );
  const all = new Map(things.map((thing) => [thing.key, thing]));
  // World and Signed in are in no list, only at the end of a connection.
  for (const ref of connections.flatMap(({ from, to }) => [from, to] as (typeof from & { label?: string })[])) {
    const key = keyOf(LISTS[ref.type], ref.id);
    if (!all.has(key)) all.set(key, { key, resource: LISTS[ref.type], kind: ref.type, id: ref.id, name: ref.label ?? ref.id, row: {} });
  }
  return all;
}

/** Who uses what: the types of fields, bodies, answers and payloads, the references of tables, and the connections. */
function listUses({ rows, connections }: StoredModel): Use[] {
  const uses: Use[] = [];
  const add = (user: string, resource: string, id: unknown, where: string, does = 'uses', isNear = false): void => {
    if (id !== undefined && id !== null && user !== keyOf(resource, id)) uses.push({ user, used: keyOf(resource, id), does, where, ...(isNear ? { isNear } : {}) });
  };
  for (const type of rows['data-types'] ?? []) {
    const user = keyOf('data-types', type.id);
    for (const base of listOf(type.baseTypeIds)) add(user, 'data-types', base, 'base');
    for (const field of listOf(type.fields)) {
      add(user, 'data-types', field.dataTypeId, String(field.name));
      add(user, 'enums', field.enumId, String(field.name));
      add(user, 'rule-sets', field.ruleSetId, String(field.name));
    }
  }
  for (const endpoint of rows.endpoints ?? []) {
    const user = keyOf('endpoints', endpoint.id);
    for (const [word, key] of TYPE_KEYS) add(user, 'data-types', endpoint[key], word);
    for (const answer of listOf(endpoint.responseDataTypes)) add(user, 'data-types', answer.dataTypeId, String(answer.httpStatusCode));
  }
  for (const each of rows.functions ?? []) {
    add(keyOf('functions', each.id), 'data-types', each.inputDataTypeId, 'input');
    add(keyOf('functions', each.id), 'data-types', each.outputDataTypeId, 'output');
  }
  for (const event of rows.events ?? []) add(keyOf('events', event.id), 'data-types', event.payloadDataTypeId, 'payload');
  for (const table of rows.tables ?? []) {
    const user = keyOf('tables', table.id);
    const nameOf = (id: unknown): string => String(listOf(table.columns).find((column) => column.id === id)?.name ?? id);
    for (const column of listOf(table.columns)) add(user, 'enums', column.enumId, String(column.name));
    for (const key of listOf(table.foreignKeys)) add(user, 'tables', key.targetTableId, listOf(key.columnIds).map(nameOf).join(' and '), 'refers to', true);
  }
  for (const collection of rows.collections ?? []) {
    add(keyOf('collections', collection.id), 'data-types', collection.dataTypeId, 'documents');
    const readFields = (fields: Entry[], path: string): void => {
      for (const field of fields) {
        add(keyOf('collections', collection.id), 'enums', field.enumId, `${path}${String(field.name)}`);
        const reference = field.reference as { kind: string; targetId: string } | undefined;
        add(keyOf('collections', collection.id), reference?.kind === 'table' ? 'tables' : 'collections', reference?.targetId, `${path}${String(field.name)}`, 'refers to', true);
        readFields(listOf(field.fields), `${path}${String(field.name)}.`);
      }
    };
    readFields(listOf(collection.fields), '');
  }
  for (const variable of rows.variables ?? []) for (const id of listOf(variable.serviceIds)) add(keyOf('services', id), 'variables', variable.id, 'environment', 'reads');
  for (const { from, to, access } of connections) {
    const [caller, called] = [keyOf(LISTS[from.type], from.id), keyOf(LISTS[to.type], to.id)];
    // What an event reaches depends on the event; the event does not depend on it.
    if (from.type === 'event') uses.push({ user: called, used: caller, does: 'receives', isCall: true });
    else uses.push({ user: caller, used: called, does: nameCall(from.type, to.type, access), isCall: true });
    // The code of an endpoint checks who calls, so it knows the actor by name.
    if (from.type === 'actor') uses.push({ user: called, used: caller, does: 'lets in', where: 'caller', isNear: true });
  }
  return uses;
}

function nameCall(from: ElementType, to: ElementType, access: string | undefined): string {
  if (to === 'event') return 'sends';
  if (to === 'database') return access === 'read' ? 'reads' : 'reads and writes';
  return from === 'cronJob' ? 'starts' : 'calls';
}

const describeThing = ({ kind, id, name, service }: Thing): Omit<Hit, 'reasons'> => ({ kind, id, name, ...(service ? { service } : {}) });

/** What a change of the thing reaches. */
function traceImpact(start: Thing, things: ReadonlyMap<string, Thing>, uses: ReadonlyMap<string, Use[]>): Impact {
  // A service is what it has; who works with a table is only known of its database.
  const parts = start.resource === 'services' ? [...things.values()].filter(({ row, service }) => service !== undefined && row.serviceId === start.id).map(({ key }) => key) : [];
  const database = start.row.databaseId === undefined ? [] : [keyOf('databases', start.row.databaseId)];
  const seen = new Set([start.key, ...parts, ...database]);
  let last: string[] = [];
  const reach = (from: Iterable<string>, accepts: (use: Use) => boolean): Hit[] => {
    const found = new Map<string, Hit>();
    for (const used of from) {
      for (const use of uses.get(used) ?? []) {
        const user = things.get(use.user);
        if (!user || seen.has(use.user) || !accepts(use)) continue;
        const hit = found.get(use.user) ?? { ...describeThing(user), reasons: [] };
        hit.reasons.push({ does: use.does, of: things.get(used)?.name ?? used, ...(use.where ? { where: use.where } : {}) });
        found.set(use.user, hit);
      }
    }
    for (const key of found.keys()) seen.add(key);
    last = [...found.keys()];
    return [...found.values()];
  };
  const own = [...seen];
  const users = reach([start.key], (use) => !use.isCall && !use.isNear);
  const reached = last;
  users.push(...reach([start.key], (use) => use.isNear === true));
  const callers = reach([...own, ...reached], (use) => use.isCall === true);
  const indirect: Hit[] = [];
  // From here on all that is reached counts, whether it calls or names what was reached before. Of a table it is not
  // known whom it reached: any caller of its database may never touch it.
  let from = database.length > 0 ? [] : [...reached, ...last];
  while (from.length > 0) {
    indirect.push(...reach(from, (use) => !use.isNear));
    from = last;
  }
  return { kind: start.kind, id: start.id, name: start.name, users, callers, indirect };
}

/** Who calls something: directly, or by calling one that does. */
export type Callers = { callers: Hit[]; indirect: Hit[] };

/**
 * Who calls one of the things, or what is made of them: a type stands in others, in bodies and in payloads. An actor has
 * no code to look at.
 */
function traceCallers(starts: string[], things: ReadonlyMap<string, Thing>, uses: ReadonlyMap<string, Use[]>): Callers {
  const listNear = (key: string): Use[] => (uses.get(key) ?? []).filter(({ isNear }) => !isNear);
  // A list that grows while it is read.
  const spread = (from: string[]): string[] => {
    const all = new Set(from);
    for (const key of all) for (const use of listNear(key)) if (!use.isCall) all.add(use.user);
    return [...all];
  };
  const listCallers = (from: string[], known: ReadonlySet<string>): Hit[] => {
    const found = new Map<string, Hit>();
    for (const used of from) {
      for (const use of listNear(used)) {
        const user = things.get(use.user);
        if (!use.isCall || !user || user.resource === 'actors' || known.has(use.user)) continue;
        const hit = found.get(use.user) ?? { ...describeThing(user), reasons: [] };
        hit.reasons.push({ does: use.does, of: things.get(used)?.name ?? used });
        found.set(use.user, hit);
      }
    }
    return [...found.values()];
  };
  const keysOf = (hits: Hit[]): string[] => hits.map(({ kind, id }) => keyOf(KINDS.find((each) => each.word === kind)?.resource ?? kind, id));
  const callers = listCallers(spread(starts), new Set());
  const known = new Set([...starts, ...keysOf(callers)]);
  const indirect: Hit[] = [];
  for (let from = callers; from.length > 0; ) {
    from = listCallers(keysOf(from), known);
    for (const key of keysOf(from)) known.add(key);
    indirect.push(...from);
  }
  return { callers, indirect };
}

/** Works out what a change reaches, with the model read once for any number of things. */
export type Tracer = { things: Thing[]; trace: (thing: Thing) => Impact; traceCallers: (changed: { resource: string; id: string }[]) => Callers };

export function buildTracer(model: StoredModel): Tracer {
  const things = listThings(model);
  const uses = Map.groupBy(listUses(model), ({ used }) => used);
  return {
    things: [...things.values()],
    trace: (thing) => traceImpact(thing, things, uses),
    traceCallers: (changed) => traceCallers(changed.map(({ resource, id }) => keyOf(resource, id)), things, uses),
  };
}

/** The one thing the words name: `Loan`, `type Loan`, `POST /loans`, `orders:POST /loans`, an id. */
export function findThing(things: Thing[], words: string[]): Thing {
  const list = (text: string, isExact: boolean, resource?: string): Thing[] => {
    const fold = (name: string): string => (isExact ? name : name.toLowerCase());
    const namesOf = ({ id, name, service, row }: Thing): string[] => [id, name, ...(service && name.startsWith(`${service}:`) ? [name.slice(service.length + 1)] : service ? [`${service}:${name}`] : []), ...(typeof row.name === 'string' ? [row.name] : [])];
    return things.filter((thing) => (resource === undefined || thing.resource === resource) && namesOf(thing).some((name) => fold(name) === fold(text)));
  };
  const text = words.join(' ').trim();
  const [word = '', ...rest] = words.flatMap((each) => each.split(/\s+/)).filter(Boolean);
  const resource = rest.length === 0 ? undefined : (Object.keys(MORE_KINDS).find((key) => key === word || MORE_KINDS[key] === word) ?? readKind(word)?.resource);
  for (const isExact of [true, false]) {
    const found = [...new Set([...(resource === undefined ? [] : list(rest.join(' '), isExact, resource)), ...list(text, isExact)])];
    if (found.length === 1) return found[0]!;
    if (found.length > 1) throw new CliError('usage', `${found.length} things are called "${text}"`, `Say which one:\n${found.map((thing) => `  genara model impact ${thing.kind} ${found.some((other) => other !== thing && other.kind === thing.kind && other.name === thing.name) ? thing.id : thing.name}`).join('\n')}`);
  }
  const pool = resource === undefined ? things : things.filter((thing) => thing.resource === resource);
  const near = rankByName(resource === undefined ? text : rest.join(' '), pool.map(({ name }) => name)).slice(0, 3);
  throw new CliError('not_found', `nothing in the model is called "${text}"`, near.length > 0 ? `Close to it: ${near.join(', ')}. \`genara model show\` lists all.` : 'The model is empty: `genara model` shows how to begin.');
}

const SHOWN = 4;

// The service in front of an endpoint or function: `orders:` of orders:POST /loans.
const SERVICE_PREFIX = /^[^\s:]+:/;

/** The names on one line, a service only in front of the first of its own; of many the first ones and how many more. */
export function joinNames(names: string[]): string {
  const all = [...new Set(names)];
  const shown = all.slice(0, all.length > SHOWN + 1 ? SHOWN : all.length);
  const short = shown.map((name, index) => {
    const prefix = SERVICE_PREFIX.exec(name)?.[0];
    return prefix !== undefined && index > 0 && shown[index - 1]!.startsWith(prefix) ? name.slice(prefix.length) : name;
  });
  return `${short.join(', ')}${shown.length < all.length ? ` and ${all.length - shown.length} more` : ''}`;
}

const describeReasons = (reasons: Reason[], isMany: boolean): string =>
  [...Map.groupBy(reasons, ({ does }) => does)]
    // One calls, many call: the s at the end of a word goes.
    .map(([does, group]) => `${isMany ? does.replace(/s\b/g, '') : does} ${joinNames(group.map(({ of }) => of))}`)
    .join(' and ');

/** The hits as `billing:POST /checkout calls POST /loans`, those of one service that say the same on one line; a service that is hit as a whole is named alone. */
export function describeHits(hits: Hit[], things: Thing[]): string[] {
  const sizes = Map.groupBy(things.filter(({ service }) => service !== undefined), ({ service }) => service);
  const alike = Map.groupBy(hits, ({ service, reasons }) => `${service ?? ''}\n${describeReasons(reasons, false)}`);
  return [...alike.values()].map((group) => {
    const { service, reasons } = group[0]!;
    const isWhole = service !== undefined && group.length > 1 && group.length === sizes.get(service)!.length;
    return `${isWhole ? service : joinNames(group.map(({ name }) => name))} ${describeReasons(reasons, !isWhole && group.length > 1)}`;
  });
}

const PLURALS: Record<string, string> = { type: 'types', enum: 'enums', table: 'tables', collection: 'collections', endpoint: 'endpoints', function: 'functions', event: 'events', service: 'services' };

export function formatImpact(impact: Impact, things: Thing[]): string {
  const lines: [head: string, text: string][] = [];
  for (const [kind, group] of Map.groupBy(impact.users, (hit) => hit.kind)) {
    lines.push([PLURALS[kind] ?? kind, group.map(({ name, reasons }) => `${name} (${joinNames(reasons.map(({ where }) => where ?? ''))})`).join(', ')]);
  }
  const block = (head: string, texts: string[]): void => texts.forEach((text, index) => lines.push([index === 0 ? head : '', text]));
  block('callers', describeHits(impact.callers, things));
  block('indirect', describeHits(impact.indirect, things));
  // A line that ends in `and 12 more`, or goes on behind it.
  const isShort = lines.some(([, text]) => / and \d+ more\b/.test(text));
  const width = Math.max(...lines.map(([head]) => head.length));
  const isStored = impact.kind === 'table' || impact.kind === 'collection';
  const note = isStored && impact.callers.length > 0 ? [`  The model says who works with the database, not with which ${impact.kind} of it, so some of the callers may not touch it.`] : [];
  return [`${impact.name} (${impact.kind})`, ...(lines.length > 0 ? lines.map(([head, text]) => `  ${head.padEnd(width)}  ${text}`) : ['  nothing in the model uses it']), ...note, ...(isShort ? ['  --json lists every one.'] : [])].join('\n');
}

/** `model impact`: what a change of one thing reaches. */
export async function showImpact(words: string[], project: string): Promise<void> {
  const { things, trace } = buildTracer(await readWhole(project));
  const impact = trace(findThing(things, words));
  if (currentFlags().json) return print(impact);
  process.stdout.write(`${formatImpact(impact, things)}\n`);
}

// What others are written against. A table or a variable is a matter of the service that has it.
const CONTRACTS = new Set(['data-types', 'enums', 'rule-sets', 'endpoints', 'functions', 'events']);

/** Whether others are written against what changed, so that it is worth a look who they are. */
const mayAffect = ({ action, resource }: ApplyChange): boolean => CONTRACTS.has(resource) && (action === 'update' || action === 'delete');

/** The project as it is, or nothing when it cannot be read: a change that is written is not reported as failed for it. */
export const readTracer = (project: string): Promise<Tracer | undefined> =>
  readWhole(project).then(buildTracer, () => {
    process.stderr.write('who calls what changed could not be read\n');
    return undefined;
  });

/** Who calls what these changes touched: a deleted thing has its callers in the model `before`, a changed one now. */
export async function readAffected(changes: ApplyChange[], ids: ReadonlyMap<ApplyChange, string>, project: string, before: Tracer | undefined): Promise<{ affected: Callers; lines: string[] }> {
  const pick = (action: ApplyChange['action'], accepts = (_change: ApplyChange): boolean => true): { resource: string; id: string }[] =>
    changes.filter((change) => change.action === action && accepts(change) && ids.has(change)).map((change) => ({ resource: change.resource, id: ids.get(change)! }));
  const updated = pick('update', mayAffect);
  // What is new was written with the change.
  const created = new Set(pick('create').map(({ id }) => id));
  const affected: Callers = { callers: [], indirect: [] };
  const lines: string[] = [];
  for (const [tracer, changed] of [[before, pick('delete', mayAffect)], [updated.length > 0 ? await readTracer(project) : undefined, updated]] as const) {
    if (!tracer) continue;
    const found = tracer.traceCallers(changed);
    for (const key of ['callers', 'indirect'] as const) {
      const hits = found[key].filter(({ id }) => !created.has(id));
      affected[key].push(...hits);
      lines.push(...describeHits(hits, tracer.things).map((line) => (key === 'indirect' ? `indirect: ${line}` : line)));
    }
  }
  return { affected, lines: [...new Set(lines)] };
}
