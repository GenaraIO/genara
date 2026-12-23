import { effectiveAccess, type ProjectSpecification } from '@genara-io/model';
import type { PluginWarning } from '../plugins/plugin-warnings';

const countItems = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * The databases no workflow arrow connects to a service: their own files render, but no service gets a client or models
 * for them (genara/prisma, an ORM). Each warning names the database and `databases link`, which draws that arrow locally and
 * on the platform alike.
 */
export function findUnreachedDatabases(spec: ProjectSpecification): PluginWarning[] {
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
            `Connect it, once ${service} has an endpoint:`,
          `  genara model databases link ${database.name} --service ${service} --access readwrite`,
          `or draw a workflow arrow from ${service} to the database in genara studio.`,
        ].join('\n'),
      };
    });
}
