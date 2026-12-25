import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { CliError } from '../../../packages/core/src/errors';
import { parseShortField } from '../../../packages/cli-kit/src/commander';
import type { ApiRequest } from './transport.js';

// `genara model apply -f shop.yaml`: the model of a file, entry by entry. An entry is found by its name: there it is
// changed, else created. Names work wherever an id is asked for (the transport looks them up), and a field may be
// written in short (`tags:STRING[]?`). One process for the whole file, instead of a command per entry.

/** The resources a file may hold, in the order they are applied: what is referred to before what refers to it. */
export const APPLY_ORDER = ['services', 'workloads', 'actors', 'enums', 'rule-sets', 'variables', 'data-types', 'databases', 'tables', 'collections', 'events', 'external-tools', 'endpoints', 'functions', 'cron-jobs', 'flows'] as const;

/** Resources that belong to a service: their entries name it under `service`. */
const OF_A_SERVICE = new Set(['endpoints', 'functions']);

/** Resources whose route is the service's own: the others take the service in the body. */
const UNDER_A_SERVICE = new Set(['endpoints']);

export type ModelFile = Record<string, Record<string, unknown>[]>;

export type ApplyChange = { action: 'create' | 'update'; resource: string; name: string };

export type Send = (request: ApiRequest) => Promise<unknown>;

const kebab = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/_/g, '-').toLowerCase();

/** The model of a YAML or JSON file (YAML reads JSON too), its keys in the spelling of the commands: data-types, dataTypes. */
export function readModelFile(file: string, text = readFileSync(file, 'utf8')): ModelFile {
  let value: unknown;
  try {
    value = parseYaml(text);
  } catch (error) {
    throw new CliError('usage', `${file} is no readable YAML or JSON: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new CliError('usage', `${file} holds no model`, 'Write the resources as keys, each with a list of entries: services:, data-types:, endpoints: …');
  const model: ModelFile = {};
  for (const [key, entries] of Object.entries(value)) {
    const resource = kebab(key);
    if (!(APPLY_ORDER as readonly string[]).includes(resource)) throw new CliError('usage', `${file}: ${key} is no resource of the model`, `The resources: ${APPLY_ORDER.join(', ')}.`);
    if (!Array.isArray(entries)) throw new CliError('usage', `${file}: ${key} must be a list of entries`);
    model[resource] = entries.map((entry, index) => {
      if (entry === null || typeof entry !== 'object' || typeof (entry as { name?: unknown }).name !== 'string') throw new CliError('usage', `${file}: entry ${index + 1} of ${key} has no name`, 'Every entry is found by its name: give it one.');
      if (OF_A_SERVICE.has(resource) && typeof (entry as { service?: unknown }).service !== 'string') throw new CliError('usage', `${file}: ${key} ${(entry as { name: string }).name} names no service`, 'Give the service it belongs to: service: orders.');
      return expandFields(entry as Record<string, unknown>);
    });
  }
  return model;
}

// A field in short becomes the field; isRequired and isArray default to what the short form says.
function expandFields(entry: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(entry.fields)) return entry;
  const fields = entry.fields.map((field) => {
    if (typeof field !== 'string') return { isRequired: true, isArray: false, ...(field as object) };
    const short = parseShortField(field);
    if (!short) throw new CliError('usage', `the field "${field}" of ${String(entry.name)} is neither name:TYPE nor an object`, "Write it as item:STRING, 'tags:STRING[]?' or {name: total, type: DOUBLE}.");
    return short;
  });
  return { ...entry, fields };
}

type Row = { id: string; name?: string; serviceId?: string };

const rowsOf = (answer: unknown): Row[] => {
  const rows = Array.isArray(answer) ? answer : ((answer as { data?: unknown } | null)?.data ?? []);
  return (Array.isArray(rows) ? rows : []).filter((row): row is Row => typeof (row as Row)?.id === 'string');
};

/**
 * Applies the model to the project: what exists by name is changed (PATCH), the rest created (POST). With plan nothing
 * is written: the changes come back as they would be made. A data type whose fields name another new one of the file
 * waits for it; types that name each other are created without fields first and get them right after.
 */
export async function applyModel(model: ModelFile, project: string, send: Send, options: { plan?: boolean } = {}): Promise<ApplyChange[]> {
  const projectPath = `/project-service/${encodeURIComponent(project)}`;
  const changes: ApplyChange[] = [];
  const lists = new Map<string, Promise<Row[]>>();
  const existing = (path: string): Promise<Row[]> => {
    let rows = lists.get(path);
    if (!rows) lists.set(path, (rows = send({ method: 'GET', path }).then(rowsOf)));
    return rows;
  };
  const write = async (resource: string, base: string, entry: Record<string, unknown>, matches: (row: Row) => boolean = () => true): Promise<void> => {
    const name = String(entry.name);
    const found = (await existing(base)).find((row) => row.name === name && matches(row));
    changes.push({ action: found ? 'update' : 'create', resource, name });
    const { service, services, ...rest } = entry;
    // A function names its service in the body; a workload its services, as the command spells them (--services).
    const body = { ...rest, ...(resource === 'functions' ? { serviceId: service } : {}), ...(services !== undefined ? { serviceIds: services } : {}) };
    // A refused write names the entry of the file it came from, before the API's path and fields.
    const sendNamed = (request: ApiRequest): Promise<unknown> =>
      send(request).catch((error: unknown) => {
        if (!(error instanceof CliError)) throw error;
        throw new CliError(error.code, `${resource} ${name}: ${error.message}`, error.hint, { status: error.status, retryAfterMs: error.retryAfterMs });
      });
    if (found) {
      if (!options.plan) await sendNamed({ method: 'PATCH', path: `${base}/${encodeURIComponent(found.id)}`, body });
      return;
    }
    const made = options.plan ? null : ((await sendNamed({ method: 'POST', path: base, body })) as { id?: unknown } | null);
    // What was created is found by the next entry of that name: a data type that gets its fields in a second step.
    (await existing(base)).push({ id: typeof made?.id === 'string' ? made.id : name, name, ...(resource === 'functions' ? { serviceId: String(service) } : {}) });
  };

  for (const resource of APPLY_ORDER) {
    const entries = model[resource];
    if (!entries?.length) continue;
    if (resource === 'data-types') {
      await applyDataTypes(entries, `${projectPath}/data-types`, existing, write);
      continue;
    }
    for (const entry of entries) {
      const base = UNDER_A_SERVICE.has(resource) ? `${projectPath}/services/${encodeURIComponent(String(entry.service))}/${resource}` : `${projectPath}/${resource}`;
      // A plan does not create the services of the file: theirs is an empty list, not a refusal.
      const planned = options.plan && UNDER_A_SERVICE.has(resource) && changes.some((change) => change.resource === 'services' && change.action === 'create' && change.name === entry.service);
      if (planned && !lists.has(base)) lists.set(base, Promise.resolve([]));
      if (resource !== 'functions') {
        await write(resource, base, entry);
        continue;
      }
      // Functions of every service share one list: the one of this name on the entry's service, named or by id.
      const service = String(entry.service);
      const serviceIds = new Set([service, ...(await existing(`${projectPath}/services`)).filter((row) => row.name === service).map((row) => row.id)]);
      await write(resource, base, entry, (row) => row.serviceId !== undefined && serviceIds.has(row.serviceId));
    }
  }
  return changes;
}

async function applyDataTypes(entries: Record<string, unknown>[], base: string, existing: (path: string) => Promise<Row[]>, write: (resource: string, base: string, entry: Record<string, unknown>) => Promise<void>): Promise<void> {
  const known = new Set((await existing(base)).map((row) => row.name));
  const pending = entries.filter((entry) => !known.has(String(entry.name)));
  const waitsFor = (entry: Record<string, unknown>): string[] => {
    const named = [...((entry.fields as { type?: unknown }[] | undefined) ?? []).map((field) => field.type), ...((entry.baseTypeIds as unknown[] | undefined) ?? [])];
    return named.filter((type): type is string => typeof type === 'string' && type !== entry.name && pending.some((other) => other.name === type));
  };
  const later: Record<string, unknown>[] = [];
  // The existing ones first: they wait for nothing of the file that a new one could give them.
  for (const entry of entries.filter((each) => known.has(String(each.name)))) await write('data-types', base, entry);
  while (pending.length > 0) {
    const index = pending.findIndex((entry) => waitsFor(entry).length === 0);
    const entry = pending.splice(index === -1 ? 0 : index, 1)[0]!;
    if (index !== -1) {
      await write('data-types', base, entry);
      continue;
    }
    // A cycle: the type without fields now, with them once the others exist.
    const { baseTypeIds: _bases, ...bare } = entry;
    await write('data-types', base, { ...bare, fields: [] });
    later.push(entry);
  }
  for (const entry of later) await write('data-types', base, entry);
}
