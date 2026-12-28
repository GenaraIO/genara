import {
  ProjectSpecificationAPI,
  SPEC_VERSION,
  type ProjectSpecification,
} from '@genara-io/model';
import { listElements } from '@genara-io/plugin-sdk';
import { AppliedPluginsView, generateStack, isPinnedAs, type GenerateResult, type LoadedPlugin } from './apply.js';
import { transitionStack, type TransitionStackResult } from './transition.js';
import type { FileStore } from './file-store.js';
import { applyRefinements } from './refinements.js';

export type RenderProjectInput = {
  specData: ProjectSpecification;
  /** Every plugin at hand; the spec's pins decide which of them run. */
  plugins: LoadedPlugin[];
  /** Narrows the render to these services; absent renders every generatable one. */
  serviceIds?: string[];
};

export type RenderProjectResult = GenerateResult & { serviceIds: string[] };

/** The services at least one plugin writes code for: a plugin that runs per service, or a framework that writes the apps itself. */
export function listGeneratableServices(spec: ProjectSpecification, plugins: LoadedPlugin[]): string[] {
  const view = { specData: spec, plugins: new AppliedPluginsView(plugins) };
  const covered = new Set(
    plugins.filter(({ manifest }) => manifest.target === 'service' || manifest.contributes.runtime !== undefined).flatMap(({ manifest }) => listElements(view, manifest.id, 'service')),
  );
  return Object.keys(spec.services ?? {}).filter((id) => covered.has(id));
}

/** The stack the spec pins: every plugin at exactly its pinned version, or the reason it is missing. */
export function pinnedStack(spec: ProjectSpecification, available: LoadedPlugin[]): { plugins: LoadedPlugin[]; errors: string[] } {
  const plugins: LoadedPlugin[] = [];
  const errors: string[] = [];
  for (const entry of spec.plugins ?? []) {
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

  const generatable = listGeneratableServices(input.specData, plugins);
  const serviceIds = input.serviceIds?.length ? generatable.filter((id) => input.serviceIds!.includes(id)) : generatable;
  const result = await generateStack(store, {
    plugins,
    spec: new ProjectSpecificationAPI(input.specData),
    specData: input.specData,
    services: serviceIds.map((id) => ({ id })),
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

  const generatable = listGeneratableServices(input.specData, plugins);
  const serviceIds = input.serviceIds?.length ? generatable.filter((id) => input.serviceIds!.includes(id)) : generatable;
  const result = await transitionStack({
    before: input.before,
    plugins,
    spec: new ProjectSpecificationAPI(input.specData),
    specData: input.specData,
    services: serviceIds.map((id) => ({ id })),
    validate: { specVersion: SPEC_VERSION },
  });
  return { ...result, serviceIds };
}
