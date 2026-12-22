import { effectiveAccess, type ProjectSpecification } from '@genara-io/model';
import type { PluginWarning } from '../plugins/plugin-warnings';

const countItems = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** The two commands that draw an arrow from the service into the database in a workflow of its own (positions are required). */
export function buildArrowCommands(service: string, database: string): string {
  const workflow = `"${service} uses ${database}"`;
  const elements = JSON.stringify({ s: { type: 'service', serviceId: service, position: { x: 0, y: 0 } }, d: { type: 'database', databaseId: database, position: { x: 300, y: 0 } } });
  const connectors = JSON.stringify({ a: { originId: 's', destinationId: 'd', access: 'readwrite' } });
  return `genara model workflows create --name ${workflow} && genara model workflows save-canvas ${workflow} --elements '${elements}' --connectors '${connectors}'`;
}

/**
 * The databases no workflow arrow connects to a service: their own files render, but no service gets a client or models
 * for them (genara/prisma, an ORM). Each warning names the database and the commands that connect it; `databases link`
 * only where it works, on the platform (local: false when the spec may come from there).
 */
export function findUnreachedDatabases(spec: ProjectSpecification, options: { local?: boolean } = {}): PluginWarning[] {
  const reached = new Set(effectiveAccess({ ...spec, workflows: spec.workflows ?? {} }).resources.map((entry) => entry.resourceId));
  const names = Object.values(spec.services ?? {}).map((service) => service.name).sort();
  const service = names.length === 1 ? names[0]! : '<service>';
  return Object.entries(spec.databases ?? {})
    .filter(([id]) => !reached.has(id))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([id, database]) => {
      const tables = Object.values(spec.tables ?? {}).filter((table) => table.databaseId === id).length;
      const collections = Object.values(spec.collections ?? {}).filter((collection) => collection.databaseId === id).length;
      const content = [tables ? countItems(tables, 'table') : '', collections ? countItems(collections, 'collection') : ''].filter(Boolean).join(', ');
      return {
        message: [
          `database ${database.name}${content ? ` (${content})` : ''} is connected to no service, so no service gets a client or models for it. ` +
            `Connect it with a workflow arrow from ${service} to the database, in genara studio or with:`,
          `  ${buildArrowCommands(service, database.name)}`,
          ...(options.local ? [] : [`On the platform also: genara model databases link ${database.name} --service ${service} --access readwrite`]),
        ].join('\n'),
      };
    });
}
