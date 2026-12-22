import {
  ProjectSpecificationAPI,
  SPEC_VERSION,
  type ProjectSpecification,
} from '@genara-io/model';
import { generateStack, isPinnedAs, type GenerateResult, type LoadedPlugin } from './apply.js';
import { transitionStack, type TransitionStackResult } from './transition.js';
import type { FileStore } from './file-store.js';
import { applyRefinements } from './refinements.js';

export type RenderProjectInput = {
  specData: ProjectSpecification;
  /** Every plugin at hand; the spec's enabled pins decide which of them run. */
  plugins: LoadedPlugin[];
  /** Narrows the render to these services; absent renders every generatable one. */
  serviceIds?: string[];
};

export type RenderProjectResult = GenerateResult & { serviceIds: string[] };

/** Service scope per enabled installation, by manifest id of the plugin pinned (a pin may name its registry id); an empty scope covers every service. */
export const scopeOf = (spec: ProjectSpecification, plugins: Pick<LoadedPlugin, 'manifest' | 'artifactId'>[] = []): Record<string, string[]> =>
  Object.fromEntries(
    (spec.plugins ?? []).filter((entry) => entry.enabled).map((entry) => [plugins.find((plugin) => isPinnedAs(plugin, entry.id))?.manifest.id ?? entry.id, entry.serviceIds]),
  );

/** A service is generatable when at least one enabled per-service plugin applies to it, or a framework plugin that writes the apps of the services itself (a project plugin with a runtime profile). */
export const generatableServiceIds = (
  serviceIds: string[],
  plugins: { manifest: { id: string; target: string; contributes?: { runtime?: unknown } } }[],
  serviceScope: Record<string, string[]>,
): string[] => {
  const perService = plugins.filter((plugin) => plugin.manifest.target === 'service' || (plugin.manifest.target === 'project' && plugin.manifest.contributes?.runtime !== undefined));
  return serviceIds.filter((serviceId) =>
    perService.some((plugin) => {
      const scope = serviceScope[plugin.manifest.id];
      return !scope?.length || scope.includes(serviceId);
    }),
  );
};

/** The stack the spec pins: every enabled plugin at exactly its pinned version, or the reason it is missing. */
export function pinnedStack(spec: ProjectSpecification, available: LoadedPlugin[]): { plugins: LoadedPlugin[]; errors: string[] } {
  const plugins: LoadedPlugin[] = [];
  const errors: string[] = [];
  for (const entry of (spec.plugins ?? []).filter((reference) => reference.enabled)) {
    const found = available.filter((plugin) => isPinnedAs(plugin, entry.id));
    const exact = found.find((plugin) => plugin.manifest.version === entry.version);
    if (exact) plugins.push(exact);
    else if (found.length) errors.push(`${entry.id}: pinned ${entry.version}, found ${found.map((plugin) => plugin.manifest.version).join(', ')}`);
    else errors.push(`${entry.id}: pinned ${entry.version}, not among the plugins at hand`);
  }
  return { plugins, errors };
}

/** The one render every host shares: spec plus plugins in, files plus .genara/spec.json into `store`. */
export async function renderProject(store: FileStore, request: RenderProjectInput): Promise<RenderProjectResult> {
  // Plugins see the refined types; the pins (plugins[]) are unchanged by it.
  const input = { ...request, specData: applyRefinements(request.specData) };
  const { plugins, errors } = pinnedStack(input.specData, input.plugins);
  if (errors.length > 0) return { ordered: [], rendered: [], reports: {}, errors, serviceIds: [] };

  const serviceScope = scopeOf(input.specData, plugins);
  const generatable = generatableServiceIds(Object.keys(input.specData.services ?? {}), plugins, serviceScope);
  const serviceIds = input.serviceIds?.length ? generatable.filter((id) => input.serviceIds!.includes(id)) : generatable;
  const result = await generateStack(store, {
    plugins,
    spec: new ProjectSpecificationAPI(input.specData),
    specData: input.specData,
    services: serviceIds.map((id) => ({ id })),
    serviceScope,
    validate: { specVersion: SPEC_VERSION },
  });
  return { ...result, serviceIds };
}

export type TransitionProjectInput = RenderProjectInput & { before: ProjectSpecification | null };

/** The appended files for the step before → specData, run by the stack the new spec pins. */
export async function transitionProject(request: TransitionProjectInput): Promise<TransitionStackResult & { serviceIds: string[] }> {
  const input = { ...request, specData: applyRefinements(request.specData), before: request.before && applyRefinements(request.before) };
  const { plugins, errors } = pinnedStack(input.specData, input.plugins);
  if (errors.length > 0) return { ordered: [], files: [], reports: {}, errors, serviceIds: [] };

  const serviceScope = scopeOf(input.specData, plugins);
  const generatable = generatableServiceIds(Object.keys(input.specData.services ?? {}), plugins, serviceScope);
  const serviceIds = input.serviceIds?.length ? generatable.filter((id) => input.serviceIds!.includes(id)) : generatable;
  const result = await transitionStack({
    before: input.before,
    plugins,
    spec: new ProjectSpecificationAPI(input.specData),
    specData: input.specData,
    services: serviceIds.map((id) => ({ id })),
    serviceScope,
    validate: { specVersion: SPEC_VERSION },
  });
  return { ...result, serviceIds };
}
