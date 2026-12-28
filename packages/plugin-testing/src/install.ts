import type { PluginElementType, PluginReference, ProjectSpecification } from '@genara-io/model';
import type { LoadedPlugin } from '@genara-io/engine';
import { findPlace, listDefaultElements, listProjectElements, type InstalledPlugin } from '@genara-io/plugin-sdk';

type PluginEntry = Omit<PluginReference, 'appliesTo'> & Partial<Pick<PluginReference, 'appliesTo'>>;

/** A spec whose plugins may leave out what they apply to. */
export type TestSpec = Omit<Partial<ProjectSpecification>, 'plugins'> & { plugins?: PluginEntry[] | undefined };

/** The entry of a plugin in a spec, with the ids it applies to per type. */
export const install = (id: string, ids: Partial<Record<PluginElementType, string[]>> = {}, extra: Partial<PluginReference> = {}): PluginReference => ({
  id,
  version: '1.0.0',
  configuration: {},
  appliesTo: Object.entries(ids).flatMap(([type, list]) => list.map((elementId) => ({ type: type as PluginElementType, id: elementId }))),
  ...extra,
});

/**
 * The spec with an entry for every plugin of the stack. One the spec lacks, or lists without `appliesTo`, applies to every element of its
 * types but external tools and fields, so a test writes out a choice only where it is about one.
 */
export function installAll<Spec extends TestSpec>(specData: Spec, plugins: Pick<LoadedPlugin, 'manifest' | 'artifactId'>[], serviceIds: string[] = []): Spec {
  const known: PluginEntry[] = specData.plugins ?? [];
  const findPlugin = (id: string) => plugins.find(({ manifest, artifactId }) => id === manifest.id || id === artifactId);
  const missing = plugins.filter((plugin) => !known.some(({ id }) => findPlugin(id) === plugin));
  if (missing.length === 0 && known.every(({ appliesTo }) => appliesTo)) return specData;
  const elements = listProjectElements(specData);
  const all = { ...elements, service: [...new Set([...elements.service, ...serviceIds])] };
  const entries = [
    ...known.map((entry) => ({ entry, manifest: findPlugin(entry.id)?.manifest })),
    ...missing.map(({ manifest }) => ({ entry: { ...install(manifest.id), version: manifest.version, appliesTo: undefined }, manifest })),
  ];
  // A plugin that depends on a framework follows its services, so the frameworks are asked first.
  const frameworks = entries.flatMap(({ entry, manifest }): InstalledPlugin[] =>
    manifest && findPlace(manifest) === 'service' ? [{ manifest, appliesTo: entry.appliesTo ?? listDefaultElements(manifest, all) }] : [],
  );
  const listChosen = ({ entry, manifest }: (typeof entries)[number]): PluginReference['appliesTo'] => {
    if (entry.appliesTo || !manifest) return entry.appliesTo ?? [];
    return listDefaultElements(manifest, all, findPlace(manifest) === 'service' ? [] : frameworks);
  };
  return { ...specData, plugins: entries.map((each) => ({ ...each.entry, appliesTo: listChosen(each) })) };
}
