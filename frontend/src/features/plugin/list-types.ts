import type { Plugin } from "./types";

/** A list a column may hold on this database; `ref` is what the column stores in `listType`. */
export type ListTypeOffer = { ref: string; name: string; elementTypes: string[] };

/** The list types the enabled plugins offer for one database: its kind matches and the installation serves it. */
export function findListTypes(plugins: Plugin[], database: { id: string; kind: string }): ListTypeOffer[] {
  return plugins
    .filter((plugin) => plugin.installation.enabled)
    .flatMap((plugin) => {
      const scope = plugin.installation.databaseIds ?? [];
      return (plugin.manifest.contributes?.persistence ?? [])
        .filter((entry) => entry.scope === database.kind && (entry.binding === "project" || scope.length === 0 || scope.includes(database.id)))
        .flatMap((entry) => entry.listTypes ?? [])
        .map((listType) => ({ ref: `${plugin.manifest.id}/${listType.id}`, name: listType.name, elementTypes: listType.elementTypes }));
    });
}
