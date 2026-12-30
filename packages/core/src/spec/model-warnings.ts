import { connectionWarnings, findUnfinishedIn, type ProjectSpecification, type UnfinishedReason } from '@genara-io/model';
import { findPatternIssue } from '@genara-io/plugin-sdk';
import type { PluginWarning } from '../plugins/plugin-warnings';

const namesOf = (entries: Record<string, { name: string }> | undefined): Record<string, string> => Object.fromEntries(Object.entries(entries ?? {}).map(([id, entry]) => [id, entry.name]));

const countItems = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

// The spec as the derivations read it: a spec without connections or functions has none.
const graphOf = (spec: ProjectSpecification) => ({ ...spec, connections: spec.connections ?? {}, endpoints: spec.endpoints ?? {}, functions: spec.functions ?? {} });

/**
 * The databases no connection reaches from an endpoint or function: their own files render, but no service gets a
 * client or models for them (genara/prisma, an ORM). Each warning names the database and the `connections` command,
 * which connects it locally and on the platform alike.
 */
export function findUnreachedDatabases(spec: ProjectSpecification): PluginWarning[] {
  const unfinished = findUnfinishedIn(spec);
  const services = namesOf(spec.services);
  const only = Object.values(services).length === 1 ? Object.values(services)[0]! : '<service>';
  return Object.entries(spec.databases ?? {})
    .filter(([id]) => unfinished.has(`database:${id}`))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([id, database]) => {
      const tables = Object.values(spec.tables ?? {}).filter((table) => table.databaseId === id).length;
      const collections = Object.values(spec.collections ?? {}).filter((collection) => collection.databaseId === id).length;
      const content = [tables ? countItems(tables, 'table') : '', collections ? countItems(collections, 'collection') : ''].filter(Boolean).join(', ');
      return {
        message: [
          `database ${database.name}${content ? ` (${content})` : ''} is connected to no endpoint or function, so no service gets a client or models for it. ` +
            `Connect what uses it, an endpoint, a function or a whole service:`,
          `  genara model connect ${only} ${database.name}`,
        ].join('\n'),
      };
    });
}

/**
 * The services with no endpoint and no function: they render as an empty app, with no routes and no database client,
 * and nothing can connect to them. Each warning names the command that adds an endpoint (benchmark: an agent took the
 * empty controller for a broken render and gave up).
 */
export function findEmptyServices(spec: ProjectSpecification): PluginWarning[] {
  const unfinished = findUnfinishedIn(spec);
  return Object.entries(spec.services ?? {})
    .filter(([id]) => unfinished.has(`service:${id}`))
    .map(([, service]) => service.name)
    .sort()
    .map((name) => ({
      message: [
        `service ${name} has no endpoint, so it renders as an empty app: no routes, no database client. Model its endpoints before you write code:`,
        `  genara model add endpoint ${name} GET /<path> 200 <type>`,
      ].join('\n'),
    }));
}

const SHOWN = 10;
const listNames = (names: string[]): string => `${names.slice(0, SHOWN).join(', ')}${names.length > SHOWN ? ', …' : ''}`;

type Unused = { type: 'actor' | 'cronJob' | 'event' | 'externalTool' | 'function' | 'endpoint'; one: string; many: string; example: (name: string) => string };

// What to connect, by reason; an empty service and an unreached database have warnings of their own, for they change what renders.
const UNUSED: Record<Exclude<UnfinishedReason, 'service' | 'database'>, Unused> = {
  actor: { type: 'actor', one: 'actor calls nothing', many: 'actors call nothing', example: (name) => `${name} "GET /<path>"` },
  cronJob: { type: 'cronJob', one: 'cron job starts nothing', many: 'cron jobs start nothing', example: (name) => `${name} <function>` },
  event: { type: 'event', one: 'event is neither sent nor received', many: 'events are neither sent nor received', example: (name) => `<endpoint or function> ${name}` },
  unheard: { type: 'event', one: 'event is sent but nobody receives it', many: 'events are sent but nobody receives them', example: (name) => `${name} <endpoint or function>` },
  unsent: { type: 'event', one: 'event is received but nobody sends it', many: 'events are received but nobody sends them', example: (name) => `<endpoint or function> ${name}` },
  externalTool: { type: 'externalTool', one: 'external tool is used by nothing', many: 'external tools are used by nothing', example: (name) => `<endpoint or function> ${name}` },
  function: { type: 'function', one: 'function is called by nobody', many: 'functions are called by nobody', example: (name) => `<endpoint or function> ${name}` },
  endpoint: { type: 'endpoint', one: 'endpoint is called by nobody and stays closed', many: 'endpoints are called by nobody and stay closed', example: (name) => `<caller> ${name}` },
};

/** The service all the closed endpoints belong to, when it is one and they are several: one line opens them all. */
function findServiceOf(spec: ProjectSpecification, endpointIds: string[]): string | undefined {
  const services = new Set(endpointIds.map((id) => spec.endpoints?.[id]?.serviceId));
  const [only] = services;
  return endpointIds.length > 1 && services.size === 1 && only ? spec.services?.[only]?.name : undefined;
}

const quoted = (name: string): string => (/^[\w.-]+$/.test(name) ? name : `"${name}"`);

/** The other elements nothing is connected to, one warning per reason: either the model misses a connection or the element is not needed. */
export function findUnusedElements(spec: ProjectSpecification): PluginWarning[] {
  const names: Record<Unused['type'], Record<string, string>> = {
    actor: namesOf(spec.actors), cronJob: namesOf(spec.cronJobs), event: namesOf(spec.events), externalTool: namesOf(spec.externalTools), function: namesOf(spec.functions),
    endpoint: Object.fromEntries(Object.entries(spec.endpoints ?? {}).map(([id, endpoint]) => [id, `${endpoint.method} ${endpoint.path}`])),
  };
  const unfinished = [...findUnfinishedIn(spec)];
  return Object.entries(UNUSED).flatMap(([reason, { type, one, many, example }]) => {
    const ids = unfinished.filter(([, why]) => why === reason).map(([key]) => key.slice(type.length + 1));
    const found = ids.map((id) => names[type][id]!).sort();
    if (found.length === 0) return [];
    const service = type === 'endpoint' ? findServiceOf(spec, ids) : undefined;
    if (service) return [{ message: [`${found.length} ${many}: ${listNames(found)}. Say who may call them, World is anyone:`, `  genara model connect World ${service}`].join('\n') }];
    return [{ message: [`${found.length} ${found.length === 1 ? one : many}: ${listNames(found)}. Connect what is missing, or delete what is not needed:`, `  genara model connect ${example(quoted(found[0]!))}`].join('\n') }];
  });
}

/**
 * The connections no flow draws, as one warning that says they work without, and the functions called
 * across workloads without an input or output type (an RPC needs its messages).
 */
export function findGraphWarnings(spec: ProjectSpecification): PluginWarning[] {
  const warnings = connectionWarnings(graphOf(spec));
  const unflowed = warnings.filter((warning) => warning.path[0] === 'connections').map((warning) => warning.path[1]!);
  const untyped = warnings.filter((warning) => warning.path[0] === 'functions').map((warning) => spec.functions?.[warning.path[1]!]?.name ?? warning.path[1]!);
  const result: PluginWarning[] = [];
  if (unflowed.length > 0) {
    result.push({
      isNote: true,
      message: [
        `${countItems(unflowed.length, 'connection')} not yet documented by a flow. A flow helps people understand why a connection exists; the code does not need it. To see which, and to draw one:`,
        '  genara model connections list --unflowed',
        '  genara model flows add <flow> <from> <to>',
      ].join('\n'),
    });
  }
  for (const name of untyped) {
    result.push({ message: `function ${name} is called across workloads but declares neither an input nor an output type: an RPC needs its messages. Set them with genara model functions update ${name} --input <type> --output <type>.` });
  }
  return result;
}

/** Every text in a value: an id of the model is one, whatever the key it stands under. */
function* listTexts(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value;
  else if (typeof value === 'object' && value !== null) for (const each of Object.values(value)) yield* listTexts(each);
}

/** The data types nothing refers to: an agent wrote the input of a create under a name of its own, and the one of the resource stayed in place (benchmark). */
export function findUnusedDataTypes(spec: ProjectSpecification): PluginWarning[] {
  // Without endpoints the types may be all the project is about.
  if (Object.keys(spec.endpoints ?? {}).length === 0) return [];
  const { dataTypes = {}, fields = {}, derivations = {}, ...others } = spec;
  // A type does not use itself by its own fields and bases.
  const inTypes = [
    ...Object.values(fields).map(({ parentDataTypeId, dataTypeId }) => (parentDataTypeId === dataTypeId ? '' : dataTypeId)),
    ...Object.values(derivations).map(({ baseDataTypeId }) => baseDataTypeId),
  ];
  const used = new Set([...listTexts(others), ...inTypes]);
  const names = Object.entries(dataTypes).filter(([id, type]) => !type.isPredefined && !used.has(id)).map(([, type]) => type.name).sort();
  if (names.length === 0) return [];
  const it = names.length === 1 ? 'it' : 'them';
  return [{ message: `${names.length} ${names.length === 1 ? 'data type is' : 'data types are'} used by nothing, so no request is checked against ${it}: ${listNames(names)}. Name ${it} as the body, query or response of an endpoint, or delete ${it}. In a model file the body of a create is <Resource>Input, made from the fields of the resource; a data type of that name replaces it.` }];
}

/** The patterns no generated code checks, for not every language runs them alike: without a word any text would pass. */
export function findUncheckedPatterns(spec: ProjectSpecification): PluginWarning[] {
  const fieldsByPattern = new Map<string, string[]>();
  for (const { name, parentDataTypeId, constraints } of Object.values(spec.fields ?? {})) {
    const pattern = constraints?.pattern;
    if (pattern === undefined || !findPatternIssue(pattern)) continue;
    fieldsByPattern.set(pattern, [...(fieldsByPattern.get(pattern) ?? []), `${spec.dataTypes?.[parentDataTypeId]?.name ?? parentDataTypeId}.${name}`]);
  }
  return [...fieldsByPattern].sort(([left], [right]) => left.localeCompare(right)).map(([pattern, names]) => ({
    message: `the code does not check the pattern ${pattern} of ${listNames(names.sort())}, any text passes: ${findPatternIssue(pattern)!.message}. Write the pattern another way, or check the value in the service.`,
  }));
}

/** What the model lacks for a useful render, the empty services first: a database connection needs an endpoint. */
export const findModelWarnings = (spec: ProjectSpecification): PluginWarning[] => [...findEmptyServices(spec), ...findUnreachedDatabases(spec), ...findUnusedElements(spec), ...findUnusedDataTypes(spec), ...findUncheckedPatterns(spec), ...findGraphWarnings(spec)];
