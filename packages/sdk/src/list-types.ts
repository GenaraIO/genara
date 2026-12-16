import { resolveKind, type ProjectSpecification } from '@genara-io/sdk-spec';
import type { AppliedPlugins } from './context.js';

/** A list type some installed persistence plugin offers for a database; `ref` is what a column stores in `listType`. */
export type OfferedListType = { ref: string; pluginId: string; id: string; name: string; elementTypes: string[] };

/** The list types the installed plugins offer for one database: those whose persistence scope matches its kind and whose installation serves it. */
export function findListTypes(specData: ProjectSpecification, plugins: AppliedPlugins, databaseId: string): OfferedListType[] {
  const database = specData.databases?.[databaseId];
  if (!database) return [];
  const kind = resolveKind(database);
  return plugins.all().flatMap((plugin) => {
    const scope = specData.plugins?.find((entry) => entry.id === plugin.id)?.databaseIds;
    return (plugin.manifest.contributes.persistence ?? [])
      // A project-bound offer serves every database of its kind; a database-bound one only the chosen ones, none chosen meaning all.
      .filter((offer) => offer.scope === kind && (offer.binding === 'project' || !scope?.length || scope.includes(databaseId)))
      .flatMap((offer) => offer.listTypes ?? [])
      // A column names the list type by the pin, which survives a namespace rename; without a pin (tests) the path stands in.
      .map((listType) => ({ ref: `${plugin.artifactId ?? plugin.id}/${listType.id}`, pluginId: plugin.id, id: listType.id, name: listType.name, elementTypes: listType.elementTypes }));
  });
}

/** One sentence per column (of the given databases, default all) whose `listType` no installed plugin offers for its database, or offers for another element type. */
export function findUnservedListColumns(specData: ProjectSpecification, plugins: AppliedPlugins, databaseIds?: string[]): string[] {
  const problems: string[] = [];
  for (const table of Object.values(specData.tables ?? {})) {
    if (databaseIds && !databaseIds.includes(table.databaseId)) continue;
    const offered = findListTypes(specData, plugins, table.databaseId);
    for (const column of table.columns) {
      if (column.listType === undefined) continue;
      const found = offered.find((entry) => entry.ref === column.listType);
      if (!found) problems.push(`table "${table.name}", column "${column.name}": no installed plugin offers the list type "${column.listType}" for this database`);
      else if (!found.elementTypes.includes(column.type)) problems.push(`table "${table.name}", column "${column.name}": "${column.listType}" holds no list of ${column.type}`);
    }
  }
  return problems;
}

/** Refuses the render when a column asks for a list the stack cannot store; a list then becomes a table of its own. */
export function assertListColumnsServed(specData: ProjectSpecification, plugins: AppliedPlugins, databaseIds?: string[]): void {
  const problems = findUnservedListColumns(specData, plugins, databaseIds);
  if (problems.length > 0) throw new Error(`list columns without a list type to store them: ${problems.join('; ')}`);
}
