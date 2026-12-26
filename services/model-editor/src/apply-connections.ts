import { pairAllowed } from '@genara-io/model';
import { CliError } from '../../../packages/core/src/errors';
import { ElementResolver, type ElementRef } from '../../../packages/cli-kit/src/names';
import type { ApplyChange, Send } from './apply.js';

// The connections of a model file. Access is only ever a connection between two elements, so what the file says in short
// is written out here: `callers` of an endpoint, `services` of a database, and `connections` as they are.

type Entry = Record<string, unknown>;

/** An end is a reference, what a person types for it (`GET /books`, World, a name), or a name of one kind of element. */
type End = string | ElementRef | { type: ElementRef['type']; name: string };

type Pair = { from: End; to: End; access?: string; flow?: string };

/** What one line of the file asks for; `name` says it in words, for as many connections as it made. */
type Group = { about: string; name: (count: number) => string; pairs: Pair[]; ofService?: { service: string; database: string } };

type Stored = { from: ElementRef; to: ElementRef; access?: string; flows?: { name: string }[] };

type Context = { base: string; send: Send; plan: boolean; attempt: (about: string, run: () => Promise<void>) => Promise<void>; changes: ApplyChange[] };

const listOf = (value: unknown): string[] => (value === undefined || value === null ? [] : [value].flat().map(String));

/** How an endpoint is named as an end: its service, method and path. */
const endOf = (entry: Entry): string => `${String(entry.service)}:${String(entry.method ?? 'GET').toUpperCase()} ${String(entry.path)}`;

const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);

const countEnds = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** The entry's own callers and flow; without them those of its service. An empty list of callers keeps an endpoint closed. */
function readAccess(entry: Entry, services: Entry[]): { callers: string[]; flow?: string } {
  const service = services.find((each) => each.name === entry.service);
  return { callers: listOf(entry.callers ?? service?.callers), flow: textOf(entry.flow) ?? textOf(service?.flow) };
}

/** What the entries of a file ask for. The endpoints and functions name their service by now. */
export function listGroups(model: { services: Entry[]; databases: Entry[]; endpoints: Entry[]; functions: Entry[]; connections: Entry[] }): Group[] {
  const groups: Group[] = [];
  const byCaller = new Map<string, Pair[]>();
  for (const entry of model.endpoints) {
    const { callers, flow } = readAccess(entry, model.services);
    for (const caller of callers) {
      const key = `${caller}\n${String(entry.service)}`;
      byCaller.set(key, [...(byCaller.get(key) ?? []), { from: caller, to: endOf(entry), flow }]);
    }
  }
  for (const [key, pairs] of byCaller) {
    const [caller, service] = key.split('\n') as [string, string];
    groups.push({ about: `callers ${caller} of ${service}`, name: (count) => `${caller} to ${countEnds(count, 'endpoint')} of ${service}`, pairs });
  }
  for (const entry of model.functions) {
    for (const caller of listOf(entry.callers)) groups.push({ about: `callers of ${String(entry.name)}`, name: () => `${caller} to ${String(entry.name)}`, pairs: [{ from: caller, to: { type: 'function', name: String(entry.name) }, flow: textOf(entry.flow) }] });
  }
  for (const entry of model.databases) {
    for (const service of listOf(entry.services)) {
      const database = String(entry.name);
      groups.push({ about: `databases ${database} to ${service}`, name: (count) => `${count === 0 ? '' : `${count === 1 ? '1 endpoint or function' : `${count} endpoints and functions`} of `}${service} to ${database}`, pairs: [], ofService: { service, database } });
    }
  }
  for (const entry of model.connections) {
    groups.push({ about: `connections ${String(entry.name)}`, name: () => String(entry.name), pairs: [{ from: String(entry.from), to: String(entry.to), access: textOf(entry.access), flow: textOf(entry.flow) }] });
  }
  return groups;
}

const keyOf = (from: ElementRef, to: ElementRef): string => [from, to].map((ref) => `${ref.type}:${ref.id}#${ref.endpointKey ?? ''}`).join('>');

/** Makes the connections that are missing and draws each on its flow; one that is there with its access and flow stays untouched. */
export async function applyConnections(groups: Group[], flowOf: Map<string, string>, { base, send, plan, attempt, changes }: Context): Promise<void> {
  if (groups.length === 0) return;
  const get = (path: string): Promise<unknown> => send({ method: 'GET', path });
  const resolver = new ElementResolver(base, get);
  const answer = await get(`${base}/connections`);
  const stored = new Map<string, Stored>();
  for (const row of (Array.isArray(answer) ? answer : []) as Stored[]) stored.set(keyOf(row.from, row.to), row);
  const flows = new Map<string, string>();
  for (const row of ((await get(`${base}/flows`)) ?? []) as { id: string; name: string }[]) flows.set(row.name, row.id);

  /** Null for what a plan cannot find: it writes nothing, so the elements the file adds are not there. */
  const find = <T>(look: Promise<T>): Promise<T | null> =>
    look.catch((error: unknown) => {
      if (plan && error instanceof CliError && error.code === 'not_found') return null;
      throw error;
    });
  const resolve = async (end: End): Promise<ElementRef | undefined> => {
    if (typeof end !== 'string' && 'id' in end) return end;
    const found = await find(typeof end === 'string' ? resolver.recognize(end, { service: 'refused' }) : resolver.recognize(end.name, { service: 'refused', type: end.type }));
    return found?.kind === 'element' ? found.ref : undefined;
  };
  const findFlow = async (name: string): Promise<string> => {
    const known = flows.get(name);
    if (known) return known;
    const made = (await send({ method: 'POST', path: `${base}/flows`, body: { name } })) as { id: string };
    flows.set(name, made.id);
    changes.push({ action: 'create', resource: 'flows', name });
    return made.id;
  };
  /** Whether the connection was made or changed. */
  const connect = async ({ from: caller, to: callee, access, flow }: Pair): Promise<boolean> => {
    const from = await resolve(caller);
    const to = await resolve(callee);
    if (!from || !to) return true;
    // A pair given the wrong way round is stored turned.
    const key = pairAllowed(from.type, to.type) ? keyOf(from, to) : keyOf(to, from);
    const there = stored.get(key);
    const isEnough = access !== 'readwrite' || there?.access !== 'read';
    if (there && isEnough && (flow === undefined || there.flows?.some((each) => each.name === flow))) return false;
    if (plan) return true;
    await send({ method: 'POST', path: `${base}/connections`, body: { from, to, ...(access ? { access } : {}), ...(flow ? { flowId: await findFlow(flow) } : {}) } });
    stored.set(key, { from, to, access, flows: [...(there?.flows ?? []), ...(flow ? [{ name: flow }] : [])] });
    return true;
  };

  for (const group of groups) {
    await attempt(group.about, async () => {
      let pairs = group.pairs;
      if (group.ofService) {
        const { service, database } = group.ofService;
        const ends = (await find(resolver.listEnds(service))) ?? [];
        if (ends.length === 0 && !plan) throw new CliError('usage', `${service} has no endpoint or function, so nothing of it can reach ${database}`, 'Access goes from an endpoint or function to the database: add the endpoints of the service first.');
        pairs = ends.map(({ ref, label }) => ({ from: ref, to: { type: 'database' as const, name: database }, access: 'readwrite', flow: flowOf.get(ref.type === 'endpoint' ? `${service}:${label}` : label) }));
      }
      let made = 0;
      for (const pair of pairs) if (await connect(pair)) made += 1;
      const isNew = made > 0 || (plan && pairs.length === 0);
      changes.push({ action: isNew ? 'connect' : 'unchanged', resource: 'connections', name: group.name(made || pairs.length) });
    });
  }
}

/** The flow each endpoint and function of the file is drawn on, by how it is named as an end. */
export function mapFlows(services: Entry[], endpoints: Entry[], functions: Entry[]): Map<string, string> {
  const flows = new Map<string, string>();
  for (const entry of endpoints) {
    const { flow } = readAccess(entry, services);
    if (flow) flows.set(endOf(entry), flow);
  }
  for (const entry of functions) {
    const flow = textOf(entry.flow) ?? textOf(services.find((each) => each.name === entry.service)?.flow);
    if (flow) flows.set(String(entry.name), flow);
  }
  return flows;
}
