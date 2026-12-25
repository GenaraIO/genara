import { matchPin } from "@core/plugins/pins";
import { readLanguage } from "./frameworks";
import { appliesToServices } from "./presentation";
import type { PluginManifest } from "./types";

export type StackEntry = { kind: "language" | "framework"; id: string; label: string; color?: string };

const readManifestLanguage = (manifest: PluginManifest): string | undefined =>
  manifest.contributes?.runtime?.language;

const isServiceFramework = (manifest: PluginManifest) =>
  manifest.category === "framework" && appliesToServices(manifest);

// An installation names its plugin by the pin (<namespace uuid>/<name>), the catalog by its path.
const readIds = (manifest: PluginManifest): string[] =>
  manifest.artifactId ? [manifest.id, manifest.artifactId] : [manifest.id];

/** Languages first, then frameworks, each once: what a project's enabled plugins say it is built with. */
export const readStack = (pluginIds: readonly string[], catalog: readonly PluginManifest[]): StackEntry[] => {
  const byId = new Map(catalog.flatMap((manifest) => readIds(manifest).map((id) => [id, manifest] as const)));
  // A project copied from the platform pins by the id of the namespace, which a local catalog does not carry.
  const paths = catalog.map((manifest) => manifest.id);
  const find = (id: string) => byId.get(id) ?? byId.get(matchPin(id, paths) ?? "");
  const installed = [...new Set(pluginIds.map(find).filter((manifest) => manifest !== undefined))];
  const languages = [...new Set(installed.map(readManifestLanguage).filter((id) => id !== undefined))];
  const frameworks = installed.filter(isServiceFramework);
  return [
    ...languages.map((id): StackEntry => {
      const { label, color } = readLanguage(id);
      return { kind: "language", id, label, color };
    }),
    ...frameworks.map(
      (manifest): StackEntry => ({ kind: "framework", id: manifest.id, label: manifest.displayName ?? manifest.id }),
    ),
  ];
};

/** Path and pin of every catalog plugin that brings one of these languages, for a server-side "uses any" filter. */
export const listLanguagePluginIds = (languages: readonly string[], catalog: readonly PluginManifest[]): string[] =>
  catalog
    .filter((manifest) => {
      const language = readManifestLanguage(manifest);
      return language !== undefined && languages.includes(language);
    })
    .flatMap(readIds);
