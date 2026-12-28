import { listElementIds } from "./elements";
import type { Plugin } from "./types";

/** A list a column may hold on this database; `ref` is what the column stores in `listType`. */
export type ListTypeOffer = { ref: string; name: string; elementTypes: string[] };

/** The list types the installed plugins offer for one database: its kind matches and the plugin works on it. */
export function findListTypes(plugins: Plugin[], database: { id: string; kind: string }): ListTypeOffer[] {
  return plugins
    .filter((plugin) => plugin.installation.enabled && listElementIds(plugin.installation, "database").includes(database.id))
    .flatMap((plugin) =>
      (plugin.manifest.contributes?.persistence ?? [])
        .filter((entry) => entry.scope === database.kind)
        .flatMap((entry) => entry.listTypes ?? [])
        .map((listType) => ({ ref: `${plugin.manifest.id}/${listType.id}`, name: listType.name, elementTypes: listType.elementTypes })),
    );
}
