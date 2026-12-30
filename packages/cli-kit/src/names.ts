import { CONNECTION_TARGETS, type ElementType } from '@genara-io/model';
import { CliError } from '../../core/src/errors';

// The model's entries are named by people and addressed by id in the API. Where a command takes an id, a name is taken
// too: it is looked up in the project before the call. An id stays as it is; a name that matches nothing is passed on,
// and the API's refusal says so.

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The resources of a project whose entries have a name that commands may use instead of the id. */
const NAMED = new Set(['services', 'data-types', 'databases', 'enums', 'events', 'flows', 'functions', 'actors', 'workloads', 'rule-sets', 'external-tools', 'cron-jobs', 'collections', 'tables', 'variables']);

/** The same for the entries of one service, which are listed below it: `services/<id>/endpoints`. */
const NAMED_BELOW_SERVICE = new Set(['endpoints']);

/** Body keys that hold the id of a named entry, and its resource. */
function resourceOfKey(key: string): string | undefined {
  if (/datatypeids?$/i.test(key)) return 'data-types';
  if (/^serviceIds?$/.test(key)) return 'services';
  if (/^databaseIds?$/.test(key)) return 'databases';
  if (/^enumIds?$/.test(key)) return 'enums';
  if (/^ruleSetIds?$/.test(key)) return 'rule-sets';
  if (/^eventIds?$/.test(key)) return 'events';
  if (/^targetTableId$/.test(key)) return 'tables';
  if (/^flowIds?$/.test(key)) return 'flows';
  if (/^functionIds?$/.test(key)) return 'functions';
  if (/^actorIds?$/.test(key)) return 'actors';
  return undefined;
}

/** The resource of each element a plugin applies to; a field is named by its id only. */
const ELEMENT_RESOURCES: Record<string, string> = { service: 'services', event: 'events', database: 'databases', cronJob: 'cron-jobs', externalTool: 'external-tools' };

/** Query keys that hold the id of a named entry: `functions list --service orders`, `connections list --flow checkout`. */
const QUERY_RESOURCES: Record<string, string> = { serviceId: 'services', flow: 'flows', flowId: 'flows' };

const BUILT_IN_TYPES = new Set(['STRING', 'INTEGER', 'DOUBLE', 'BOOLEAN', 'DATE']);

export type ListCall = (path: string) => Promise<unknown>;

type Entry = { id: string; name?: string; kind?: string };

const rowsOf = (answer: unknown): Entry[] => {
  const rows = Array.isArray(answer) ? answer : ((answer as { data?: unknown } | null)?.data ?? []);
  return (Array.isArray(rows) ? rows : []).filter((row): row is Entry => typeof (row as Entry)?.id === 'string');
};

/** Looks names up, one list per resource and command. */
export class NameResolver {
  private readonly lists = new Map<string, Promise<Entry[]>>();

  /** The names this resolver replaced, by the id it put in their place. */
  readonly named = new Map<string, string>();

  constructor(
    private readonly base: string,
    readonly list: ListCall,
  ) {}

  private rows(resource: string): Promise<Entry[]> {
    let rows = this.lists.get(resource);
    if (!rows) {
      rows = this.list(`${this.base}/${resource}`).then(rowsOf, () => []);
      this.lists.set(resource, rows);
    }
    return rows;
  }

  /** What a field has for the name of an enum as its type: the built-in type of the values and the enum's id. */
  async enumTypeOf(name: string): Promise<{ type: string; enumId: string } | undefined> {
    if (ID.test(name) || BUILT_IN_TYPES.has(name)) return undefined;
    // A data type of that name goes first.
    if ((await this.rows('data-types')).some((each) => each.name === name)) return undefined;
    const row = (await this.rows('enums')).find((each) => each.name === name);
    return row && { type: row.kind === 'number' ? 'INTEGER' : 'STRING', enumId: row.id };
  }

  /** `list` is the path the entries are listed at, when they are not at the top of the project. */
  async idOf(resource: string, value: string, list = resource): Promise<string> {
    if (ID.test(value) || !(list === resource ? NAMED : NAMED_BELOW_SERVICE).has(resource)) return value;
    const matches = (await this.rows(list)).filter((row) => row.name === value);
    if (matches.length > 1) {
      throw new CliError('usage', `${matches.length} ${resource} are called "${value}"`, `Name one by its id: ${matches.map((row) => row.id).join(', ')}.`);
    }
    if (matches[0]) this.named.set(matches[0].id, value);
    return matches[0]?.id ?? value;
  }
}

/** The project part of a path of the model API, `/project-service/<project>`, or null for any other path. */
const projectBase = (path: string): string | null => path.match(/^\/project-service\/[^/]+/)?.[0] ?? null;

async function resolveBody(body: unknown, resolver: NameResolver, depth = 0, parent?: string): Promise<unknown> {
  if (depth > 3 || body === null || typeof body !== 'object') return body;
  if (Array.isArray(body)) return Promise.all(body.map((item) => resolveBody(item, resolver, depth + 1, parent)));
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    // The type of a field stays as typed: a data type's name is what the platform takes there, and local takes it too.
    const resource = parent === 'fields' && key === 'type' ? undefined : resourceOfKey(key);
    if (resource && typeof value === 'string') out[key] = await resolver.idOf(resource, value);
    else if (resource && Array.isArray(value)) out[key] = await Promise.all(value.map((item) => (typeof item === 'string' ? resolver.idOf(resource, item) : item)));
    else out[key] = await resolveBody(value, resolver, depth + 1, key);
  }
  const element = parent === 'appliesTo' && typeof out.type === 'string' ? ELEMENT_RESOURCES[out.type] : undefined;
  if (element && typeof out.id === 'string') out.id = await resolver.idOf(element, out.id);
  // No data type of that name: `status:OrderStatus` may name an enum.
  if (parent === 'fields' && (out.enumId ?? null) === null && typeof out.type === 'string') Object.assign(out, await resolver.enumTypeOf(out.type));
  return out;
}

/**
 * The request with every name, in the path and in the body, replaced by the id of the entry it names. `named` collects
 * each replaced name by its id.
 */
export async function resolveNames<T extends { method: string; path: string; body?: unknown }>(request: T, list: ListCall, named?: Map<string, string>): Promise<T> {
  const base = projectBase(request.path);
  if (!base) return request;
  const resolver = new NameResolver(base, list);
  try {
    return await resolveWith(request, base, resolver);
  } finally {
    for (const [id, name] of resolver.named) named?.set(id, name);
  }
}

/**
 * Sends the request with its names resolved. A refusal speaks of what was typed: each id that stood in for a name is
 * that name again in its message and hint (`service clinic has no endpoint`, not its uuid).
 */
export async function sendWithNames<T extends { method: string; path: string; body?: unknown }, R>(request: T, list: ListCall, send: (request: T) => Promise<R>): Promise<R> {
  const named = new Map<string, string>();
  const resolved = await resolveNames(request, list, named);
  try {
    return await send(resolved);
  } catch (error) {
    if (!(error instanceof CliError) || named.size === 0) throw error;
    const restore = (text: string) => [...named].reduce((out, [id, name]) => out.split(id).join(name), text);
    throw new CliError(error.code, restore(error.message), error.hint === undefined ? undefined : restore(error.hint), { status: error.status, retryAfterMs: error.retryAfterMs, body: error.body });
  }
}

async function resolveWith<T extends { method: string; path: string; body?: unknown }>(request: T, base: string, resolver: NameResolver): Promise<T> {
  const segments = request.path.slice(base.length).split('/');
  for (let index = 1; index + 1 < segments.length; index += 2) {
    const resource = segments[index]!;
    const value = decodeURIComponent(segments[index + 1]!);
    const list = segments[index - 2] === 'services' ? segments.slice(1, index + 1).join('/') : resource;
    if (value) segments[index + 1] = encodeURIComponent(await resolver.idOf(resource, value, list));
  }
  const path = `${base}${segments.join('/')}`;
  const body = request.body === undefined ? undefined : await resolveBody(request.body, resolver);
  const query = (request as { query?: Record<string, unknown> }).query;
  if (!query) return { ...request, path, body };
  const resolved: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(query)) {
    const resource = QUERY_RESOURCES[key];
    // `--of` names an element of any kind, as a connection's end does.
    if (key === 'of' && typeof value === 'string') resolved[key] = (await new ElementResolver(base, resolver.list).recognize(value)).id;
    else resolved[key] = resource && typeof value === 'string' ? await resolver.idOf(resource, value) : value;
  }
  return { ...request, path, body, query: resolved };
}

// A connection's end, typed as people see it: an id, an endpoint as `GET /books` (or `shop:GET /books`), or a name of
// any kind. The palette of the flows lists every element that can be an end, with its label; a service is none, it is
// only taken where the command connects to all of it (--all).

/** One end of a connection, as the API takes it. */
export type ElementRef = { type: ElementType; id: string; endpointKey?: string };

/** What a typed end turned out to be: an element, a service (with --all) or a connection (by its id). */
export type Recognized =
  | { kind: 'element'; id: string; ref: ElementRef; label: string; word: string }
  | { kind: 'service'; id: string; label: string }
  | { kind: 'connection'; id: string };

/** One end of a connection: one element, or with `service` its id and all it has. */
export type End = { label: string; service?: string; ends: { ref: ElementRef; label: string }[] };

type PaletteEntry = { id: string; label: string; detail?: string; serviceId?: string };
type Palette = Record<string, PaletteEntry[]> & { services?: { id: string; name: string }[] };

// The lists of the palette, the type of their entries and how they are called in a message.
const PALETTE_KINDS: { list: string; type: ElementType; word: string }[] = [
  { list: 'endpoints', type: 'endpoint', word: 'endpoint' },
  { list: 'functions', type: 'function', word: 'function' },
  { list: 'events', type: 'event', word: 'event' },
  { list: 'cronJobs', type: 'cronJob', word: 'cron job' },
  { list: 'databases', type: 'database', word: 'database' },
  { list: 'tools', type: 'externalTool', word: 'tool' },
  { list: 'actors', type: 'actor', word: 'actor' },
];

const METHOD_PATH = /^(?:([^:\s]+):)?\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\S+)$/i;
const BUILT_IN = /^(world|signed in)$/i;
const CONNECTION_ID = /^cn_[A-Za-z0-9_-]+$/;

type Candidate = { kind: 'element' | 'service'; id: string; type?: ElementType; label: string; word: string; detail?: string; serviceId?: string };

/** How far apart two names are, in edits: for the closest names when nothing matches. */
function distance(left: string, right: string): number {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) row[j] = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = row;
  }
  return previous[b.length]!;
}

/** The names, the closest to the typed one first. */
export const rankByName = (typed: string, names: string[]): string[] =>
  [...new Set(names)].map((name) => ({ name, score: distance(typed, name) })).sort((left, right) => left.score - right.score).map(({ name }) => name);

/** Which end of a connection a name stands at: the one that calls, or the one that is called, read or written. */
export type Side = 'caller' | 'callee';

// Where a service and an element share a name: a database or tool is no usual caller, and what is called is something the
// callers can reach. World and a database shop have nothing to do with each other, so World calls the service shop.
const NO_CALLER = new Set<ElementType>(['database', 'externalTool']);
const isUsualAt = (side: Side, type: ElementType, callers?: ElementType[]): boolean => (side === 'caller' ? !NO_CALLER.has(type) : (callers ?? (Object.keys(CONNECTION_TARGETS) as ElementType[])).some((caller) => CONNECTION_TARGETS[caller].includes(type)));

const describe = (candidate: Candidate): string => `${candidate.word} ${candidate.label}${candidate.detail && candidate.kind === 'element' && candidate.type !== 'actor' ? ` (${candidate.detail})` : ''}: ${candidate.id}`;

/** Finds the element a typed end names, with one palette per command. */
export class ElementResolver {
  private palette?: Promise<Palette>;
  private endpointNames?: Promise<Candidate[]>;

  constructor(
    private readonly base: string,
    private readonly list: ListCall,
  ) {}

  private load(): Promise<Palette> {
    this.palette ??= this.list(`${this.base}/flows/palette`).then((answer) => (answer ?? {}) as Palette);
    return this.palette;
  }

  private async candidates(): Promise<Candidate[]> {
    const palette = await this.load();
    const elements = PALETTE_KINDS.flatMap(({ list, type, word }) =>
      (palette[list] ?? []).map((entry) => ({ kind: 'element' as const, id: entry.id, type, label: entry.label, word, detail: entry.detail, serviceId: entry.serviceId })),
    );
    const services = (palette.services ?? []).map((service) => ({ kind: 'service' as const, id: service.id, label: service.name, word: 'service' }));
    return [...elements, ...services];
  }

  // An endpoint is also found by its name (listBooks): the endpoints of each service, read only when a name is looked up.
  private named(): Promise<Candidate[]> {
    this.endpointNames ??= this.load().then(async (palette) => {
      const lists = await Promise.all(
        (palette.services ?? []).map((service) =>
          this.list(`${this.base}/services/${encodeURIComponent(service.id)}/endpoints`).then(
            (answer) => rowsOf(answer).map((row) => ({ ...(row as Entry & { method?: string; path?: string }), service })),
            () => [],
          ),
        ),
      );
      return lists.flat().flatMap((row) =>
        row.name ? [{ kind: 'element' as const, id: row.id, type: 'endpoint' as const, label: row.name, word: 'endpoint', detail: `${row.method ?? ''} ${row.path ?? ''} in ${row.service.name}`.trim(), serviceId: row.service.id }] : [],
      );
    });
    return this.endpointNames;
  }

  /** What stands at one end of a connection: the element of that name, or everything a service of that name has. */
  async readEnd(typed: string, side: Side, callers?: ElementType[]): Promise<End> {
    const found = await this.recognize(typed, { side, callers });
    if (found.kind === 'service') return { label: found.label, service: found.id, ends: await this.listEnds(found.id) };
    if (found.kind === 'connection') throw new CliError('usage', `${typed} is a connection, not one of its ends`);
    return { label: found.label, ends: [{ ref: found.ref, label: found.label }] };
  }

  /** The two ends of a connection; what the caller can reach decides between a service and an element of one name. */
  async readEnds(caller: string, callee: string): Promise<[End, End]> {
    const left = await this.readEnd(caller, 'caller');
    return [left, await this.readEnd(callee, 'callee', left.service ? ['endpoint', 'function'] : left.ends.map(({ ref }) => ref.type))];
  }

  /** The endpoints and functions of a service, named or by id: all of it that can call something. */
  async listEnds(service: string): Promise<{ ref: ElementRef; label: string }[]> {
    const found = await this.recognize(service, { service: 'only' });
    return (await this.candidates())
      .filter((candidate) => candidate.serviceId === found.id && (candidate.type === 'endpoint' || candidate.type === 'function'))
      .map((candidate) => ({ ref: { type: candidate.type!, id: candidate.id }, label: candidate.label }));
  }

  /**
   * The element a typed end names. In this order: an id; an endpoint as `GET /books`, optionally `shop:GET /books`; a
   * name of any kind, exactly, else with the case ignored. A tool end may name one of its endpoints: `stripe#charges`.
   * With `type` only elements of that type are looked at, for a place that says what it names.
   * A service where `service` is 'only' (the receiver of --all), or at the `side` of a connection when no element of its
   * name belongs there; elsewhere it is refused with a word about --all.
   */
  async recognize(typed: string, options: { service?: 'only' | 'refused'; connection?: boolean; type?: ElementType; side?: Side; callers?: ElementType[] } = {}): Promise<Recognized> {
    const value = typed.trim();
    if (options.connection && CONNECTION_ID.test(value)) return { kind: 'connection', id: value };
    const hash = value.lastIndexOf('#');
    if (hash > 0) {
      const tool = await this.recognize(value.slice(0, hash), { service: 'refused' });
      if (tool.kind !== 'element' || tool.ref.type !== 'externalTool') throw new CliError('usage', `"${value}" names an endpoint of ${tool.kind === 'element' ? `the ${tool.word} ${tool.label}` : value.slice(0, hash)}`, 'Only a tool end names one of its endpoints: <tool>#<endpointKey>.');
      return { ...tool, ref: { ...tool.ref, endpointKey: value.slice(hash + 1) }, label: `${tool.label}#${value.slice(hash + 1)}` };
    }
    // World and Signed in come with every project, made when the actors are first listed.
    if (BUILT_IN.test(value) && !(await this.candidates()).some((candidate) => candidate.type === 'actor' && candidate.label.toLowerCase() === value.toLowerCase())) {
      await this.list(`${this.base}/actors`).catch(() => undefined);
      this.palette = undefined;
    }
    const all = await this.candidates();
    const wanted = (candidate: Candidate) => (options.type ? candidate.type === options.type : options.service === 'only' ? candidate.kind === 'service' : true);

    const byId = all.filter((candidate) => candidate.id === value && wanted(candidate));
    if (byId.length > 0) return this.pick(value, byId, options);

    const endpoint = METHOD_PATH.exec(value);
    if (endpoint && options.service !== 'only') {
      const [, service, method, path] = endpoint;
      const label = `${method!.toUpperCase()} ${path}`;
      const matches = all.filter((candidate) => candidate.type === 'endpoint' && candidate.label === label && (!service || candidate.detail === service || candidate.serviceId === service));
      if (matches.length > 0) return this.pick(value, matches, options);
      const endpoints = all.filter((candidate) => candidate.type === 'endpoint');
      throw this.missing(value, endpoints, service ? `no endpoint ${label} in ${service}` : `no endpoint ${label}`);
    }

    const pool = [...all, ...(options.service === 'only' ? [] : await this.named())].filter(wanted);
    const exact = pool.filter((candidate) => candidate.label === value);
    if (exact.length > 0) return this.pick(value, exact, options);
    const folded = pool.filter((candidate) => candidate.label.toLowerCase() === value.toLowerCase());
    if (folded.length > 0) return this.pick(value, folded, options);
    throw this.missing(value, pool, options.service === 'only' ? `no service called "${value}"` : `nothing called "${value}"`);
  }

  private pick(value: string, matches: Candidate[], options: { service?: 'only' | 'refused'; side?: Side; callers?: ElementType[] }): Recognized {
    // Without a side a service is no end: one that only shares the name with an element leaves the element.
    const { side } = options;
    const elements = matches.filter((candidate) => candidate.kind !== 'service');
    const atSide = side ? elements.filter((candidate) => isUsualAt(side, candidate.type!, options.callers)) : [];
    const usable = options.service === 'only' ? matches : atSide.length > 0 ? atSide : side && elements.length < matches.length ? matches.filter((candidate) => candidate.kind === 'service') : elements;
    if (usable.length === 0) {
      throw new CliError('usage', `${value} is a service, and a service is no end of a connection`, `Name one of its endpoints or functions: \`genara model show endpoint\` lists them.`);
    }
    const unique = usable.filter((candidate, index) => usable.findIndex((other) => other.id === candidate.id) === index);
    if (unique.length > 1) {
      throw new CliError('usage', `${unique.length} elements are called "${value}"`, `Name one by its id:\n${unique.map((candidate) => `  ${describe(candidate)}`).join('\n')}`);
    }
    const [found] = unique as [Candidate];
    if (found.kind === 'service') return { kind: 'service', id: found.id, label: found.label };
    return { kind: 'element', id: found.id, ref: { type: found.type!, id: found.id }, label: found.label, word: found.word };
  }

  private missing(value: string, pool: Candidate[], message: string): CliError {
    // A service is offered only where one is asked for; the first of a label stands for it.
    const offered = pool.filter((candidate) => candidate.kind === 'element' || pool.every((other) => other.kind === 'service'));
    const closest = offered
      .filter((candidate, index) => offered.findIndex((other) => other.label === candidate.label) === index)
      .map((candidate) => ({ candidate, score: distance(value, candidate.label) }))
      .sort((left, right) => left.score - right.score)
      .slice(0, 3)
      .map(({ candidate }) => `${candidate.word} ${candidate.label}`);
    return new CliError('not_found', message, closest.length > 0 ? `The closest: ${closest.join(', ')}. \`genara model flows palette\` lists every end.` : 'This project has nothing to connect yet.');
  }
}
