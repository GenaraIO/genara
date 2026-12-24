import { connectionWarnings, effectiveAccess, type ProjectSpecification } from '@genara-io/model';
import type { PluginWarning } from '../plugins/plugin-warnings';

const countItems = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

// The spec as the derivations read it: a spec without connections or functions has none.
const graphOf = (spec: ProjectSpecification) => ({ ...spec, connections: spec.connections ?? {}, endpoints: spec.endpoints ?? {}, functions: spec.functions ?? {} });

// How the command line names an endpoint: its method and path, quoted as one argument.
const endpointArgument = (spec: ProjectSpecification): string => {
  const endpoint = Object.values(spec.endpoints ?? {}).sort((a, b) => a.path.localeCompare(b.path))[0];
  return endpoint ? `"${endpoint.method} ${endpoint.path}"` : '<endpoint or function>';
};

/**
 * The databases no connection reaches from an endpoint or function: their own files render, but no service gets a
 * client or models for them (genara/prisma, an ORM). Each warning names the database and the `connections` command,
 * which connects it locally and on the platform alike.
 */
export function findUnreachedDatabases(spec: ProjectSpecification): PluginWarning[] {
  const reached = new Set(effectiveAccess(graphOf(spec)).resources.map((entry) => entry.resourceId));
  const caller = endpointArgument(spec);
  return Object.entries(spec.databases ?? {})
    .filter(([id]) => !reached.has(id))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([id, database]) => {
      const tables = Object.values(spec.tables ?? {}).filter((table) => table.databaseId === id).length;
      const collections = Object.values(spec.collections ?? {}).filter((collection) => collection.databaseId === id).length;
      const content = [tables ? countItems(tables, 'table') : '', collections ? countItems(collections, 'collection') : ''].filter(Boolean).join(', ');
      return {
        message: [
          `database ${database.name}${content ? ` (${content})` : ''} is connected to no endpoint or function, so no service gets a client or models for it. ` +
            'Connect the endpoints and functions that use it, on the flow that explains why:',
          `  genara model connections ${caller} ${database.name} --access readwrite --flow <flow>`,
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
  const used = new Set([...Object.values(spec.endpoints ?? {}), ...Object.values(spec.functions ?? {})].map((part) => part.serviceId));
  return Object.entries(spec.services ?? {})
    .filter(([id]) => !used.has(id))
    .map(([, service]) => service.name)
    .sort()
    .map((name) => ({
      message: [
        `service ${name} has no endpoint, so it renders as an empty app: no routes, no database client. Model its endpoints before you write code:`,
        `  genara model endpoints create --service ${name} --name <name> --method GET --path /<path>`,
      ].join('\n'),
    }));
}

const SHOWN = 10;

/**
 * The connections no flow draws, as one warning (nothing explains why the access exists), and the functions called
 * across workloads without an input or output type (an RPC needs its messages).
 */
export function findGraphWarnings(spec: ProjectSpecification): PluginWarning[] {
  const warnings = connectionWarnings(graphOf(spec));
  const unflowed = warnings.filter((warning) => warning.path[0] === 'connections').map((warning) => warning.path[1]!);
  const untyped = warnings.filter((warning) => warning.path[0] === 'functions').map((warning) => spec.functions?.[warning.path[1]!]?.name ?? warning.path[1]!);
  const result: PluginWarning[] = [];
  if (unflowed.length > 0) {
    result.push({
      message: [
        `${countItems(unflowed.length, 'connection')} no flow draws, so nothing explains why the access exists: ${unflowed.slice(0, SHOWN).join(', ')}${unflowed.length > SHOWN ? ', …' : ''}.`,
        'Draw each on the flow it belongs to, or delete it if nothing needs it:',
        '  genara model flows add <flow> <from> <to>',
        '  genara model connections list --unflowed',
      ].join('\n'),
    });
  }
  for (const name of untyped) {
    result.push({ message: `function ${name} is called across workloads but declares neither an input nor an output type: an RPC needs its messages. Set them with genara model functions update ${name} --input <type> --output <type>.` });
  }
  return result;
}

/** What the model lacks for a useful render, the empty services first: a database connection needs an endpoint. */
export const findModelWarnings = (spec: ProjectSpecification): PluginWarning[] => [...findEmptyServices(spec), ...findUnreachedDatabases(spec), ...findGraphWarnings(spec)];
