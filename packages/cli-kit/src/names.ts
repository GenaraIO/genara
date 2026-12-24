import { CliError } from '../../core/src/errors';

// The model's entries are named by people and addressed by id in the API. Where a command takes an id, a name is taken
// too: it is looked up in the project before the call. An id stays as it is; a name that matches nothing is passed on,
// and the API's refusal says so.

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The resources of a project whose entries have a name that commands may use instead of the id. */
const NAMED = new Set(['services', 'data-types', 'databases', 'enums', 'events', 'workflows', 'rule-sets', 'external-tools', 'cron-jobs', 'collections', 'tables', 'variables']);

/** The same for the entries of one service, which are listed below it: `services/<id>/endpoints`. */
const NAMED_BELOW_SERVICE = new Set(['endpoints', 'processes']);

/** Body keys that hold the id of a named entry, and its resource. */
function resourceOfKey(key: string): string | undefined {
  if (/datatypeids?$/i.test(key)) return 'data-types';
  if (/^serviceIds?$/.test(key)) return 'services';
  if (/^databaseIds?$/.test(key)) return 'databases';
  if (/^enumIds?$/.test(key)) return 'enums';
  if (/^ruleSetIds?$/.test(key)) return 'rule-sets';
  if (/^eventIds?$/.test(key)) return 'events';
  if (/^targetTableId$/.test(key)) return 'tables';
  return undefined;
}

const BUILT_IN = new Set(['STRING', 'INTEGER', 'DOUBLE', 'BOOLEAN', 'DATE']);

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
    private readonly list: ListCall,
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
    if (ID.test(name) || BUILT_IN.has(name)) return undefined;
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
    // The type of a field is a data type as well: `--fields order:Order`.
    const resource = parent === 'fields' && key === 'type' ? 'data-types' : resourceOfKey(key);
    if (resource && typeof value === 'string') out[key] = await resolver.idOf(resource, value);
    else if (resource && Array.isArray(value)) out[key] = await Promise.all(value.map((item) => (typeof item === 'string' ? resolver.idOf(resource, item) : item)));
    else out[key] = await resolveBody(value, resolver, depth + 1, key);
  }
  // No data type of that name: `status:OrderStatus` may name an enum.
  if (parent === 'fields' && out.enumId === undefined && typeof out.type === 'string') Object.assign(out, await resolver.enumTypeOf(out.type));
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
    throw new CliError(error.code, restore(error.message), error.hint === undefined ? undefined : restore(error.hint), { status: error.status, retryAfterMs: error.retryAfterMs });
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
  return { ...request, path, body };
}
