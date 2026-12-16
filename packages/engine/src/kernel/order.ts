import { satisfies } from '@genara-io/plugin-sdk';
import { GENARA_ENGINE_VERSION } from '@genara-io/plugin-sdk';
import { engineRange, type PluginManifestV2 } from '@genara-io/plugin-sdk';

/**
 * Root→leaf total order. Edges are hard dependencies plus soft extends targets that are present;
 * Kahn's algorithm with a lexicographic frontier makes the order deterministic — same stack,
 * same order, same bytes.
 */
export function orderPlugins(manifests: PluginManifestV2[]): { ordered: string[]; errors: string[] } {
  const ids = new Set(manifests.map((manifest) => manifest.id));
  const incoming = new Map<string, Set<string>>();
  const outgoing = new Map<string, Set<string>>();
  for (const id of ids) {
    incoming.set(id, new Set());
    outgoing.set(id, new Set());
  }

  for (const manifest of manifests) {
    const targets = [
      ...Object.keys(manifest.dependencies),
      ...Object.keys(manifest.extends).filter((id) => ids.has(id)),
    ];
    for (const target of targets) {
      if (!ids.has(target)) continue;
      incoming.get(manifest.id)!.add(target);
      outgoing.get(target)!.add(manifest.id);
    }
  }

  const ordered: string[] = [];
  const ready = [...ids].filter((id) => incoming.get(id)!.size === 0).sort();

  while (ready.length > 0) {
    const id = ready.shift()!;
    ordered.push(id);
    for (const dependent of [...outgoing.get(id)!].sort()) {
      const remaining = incoming.get(dependent)!;
      remaining.delete(id);
      if (remaining.size === 0) {
        ready.push(dependent);
        ready.sort();
      }
    }
  }

  if (ordered.length !== ids.size) {
    const stuck = [...ids].filter((id) => !ordered.includes(id)).sort();
    return { ordered: [], errors: [`dependency cycle among: ${stuck.join(', ')}`] };
  }

  return { ordered, errors: [] };
}

export type ValidateContext = {
  /** Version of the ProjectSpecification schema the host feeds in, e.g. '7.0.0'. */
  specVersion?: string;
  engineVersion?: string;
};

export function validateStack(manifests: PluginManifestV2[], context: ValidateContext = {}): string[] {
  const errors: string[] = [];
  const engineVersion = context.engineVersion ?? GENARA_ENGINE_VERSION;
  const byId = new Map<string, PluginManifestV2>();

  for (const manifest of manifests) {
    if (byId.has(manifest.id)) errors.push(`${manifest.id}: appears twice in the stack`);
    byId.set(manifest.id, manifest);
  }

  for (const manifest of manifests) {
    if (!satisfies(engineVersion, engineRange(manifest))) {
      errors.push(
        `${manifest.id}: needs engine ${engineRange(manifest)}, this host is ${engineVersion}`,
      );
    }
    if (manifest.engines.spec && context.specVersion && !satisfies(context.specVersion, manifest.engines.spec)) {
      errors.push(`${manifest.id}: needs spec ${manifest.engines.spec}, this project is ${context.specVersion}`);
    }

    for (const [target, range] of Object.entries(manifest.dependencies)) {
      const found = byId.get(target);
      if (!found) errors.push(`${manifest.id}: missing hard dependency ${target}`);
      else if (!satisfies(found.version, range)) {
        errors.push(`${manifest.id}: needs ${target} ${range}, stack has ${found.version}`);
      }
    }

    for (const [target, range] of Object.entries(manifest.extends)) {
      const found = byId.get(target);
      if (found && !satisfies(found.version, range)) {
        errors.push(`${manifest.id}: extends ${target} ${range}, stack has ${found.version}`);
      }
    }

    for (const target of manifest.conflictsWith) {
      if (byId.has(target)) errors.push(`${manifest.id}: conflicts with installed ${target}`);
    }
  }

  return errors;
}
