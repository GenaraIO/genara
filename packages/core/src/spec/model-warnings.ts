import { effectiveAccess, type ProjectSpecification } from '@genara-io/model';
import type { PluginWarning } from '../plugins/plugin-warnings';

const countItems = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * The databases no workflow arrow connects to a service: their own files render, but no service gets a client or models
 * for them (genara/prisma, an ORM). Each warning names the database and both ways to connect it.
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
        message:
          `database ${database.name}${content ? ` (${content})` : ''} is connected to no service, so no service gets a client or models for it. ` +
          `Connect it with a workflow arrow from an endpoint or process of ${service} to the database (genara studio); ` +
          `on the platform: genara model databases link ${database.name} --service-id ${service} --access readwrite`,
      };
    });
}
