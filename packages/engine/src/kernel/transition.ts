import type { ProjectSpecification } from '@genara-io/model';
import type { TransitionContext } from '@genara-io/plugin-sdk';
import { AppliedPluginsView, configFor, type ApplyStackInput, type PluginRunReport } from './apply.js';
import { matchIds } from './match-ids.js';
import { orderPlugins, validateStack } from './order.js';
import { matchesOwnedPath } from './owned-paths.js';
import { normalizePath } from './workspace.js';

export type TransitionStackInput = ApplyStackInput & {
  /** The spec the project was last rendered from; null when it starts now. */
  before: ProjectSpecification | null;
};

export type TransitionStackResult = {
  ordered: string[];
  /** Only new files, all under some plugin's appendPaths. */
  files: { path: string; content: string; pluginId: string }[];
  reports: Record<string, PluginRunReport>;
  errors: string[];
};

/**
 * The step from `before` to `specData`, root to leaf like a render. Only plugins with a
 * transition() take part; each may only create files under its own appendPaths, once. A table that only got a new id is the
 * same table to them (matchIds).
 */
export async function transitionStack(input: TransitionStackInput): Promise<TransitionStackResult> {
  const manifests = input.plugins.map((plugin) => plugin.manifest);
  const errors = validateStack(manifests, input.validate);
  const { ordered, errors: orderErrors } = orderPlugins(manifests);
  errors.push(...orderErrors);
  if (errors.length > 0) return { ordered: [], files: [], reports: {}, errors };

  const before = input.before && matchIds(input.before, input.specData);
  const applied = new AppliedPluginsView(input.plugins);
  const byId = new Map(input.plugins.map((plugin) => [plugin.manifest.id, plugin]));
  const files = new Map<string, { content: string; pluginId: string }>();
  const reports: Record<string, PluginRunReport> = {};

  for (const id of ordered) {
    const plugin = byId.get(id)!;
    const transition = plugin.module.transition;
    if (!transition) continue;
    const log: string[] = [];
    const created: string[] = [];
    const serviceConfig = Object.fromEntries(
      input.services.map((service) => [service.id, configFor(plugin, input.specData, service.id)]),
    );
    const scope = input.serviceScope?.[id];
    const targeted = scope?.length ? input.services.filter((service) => scope.includes(service.id)) : input.services;
    const runs =
      plugin.manifest.target === 'service'
        ? targeted.map((service) => ({ serviceId: service.id as string | undefined, config: serviceConfig[service.id]! }))
        : [{ serviceId: undefined, config: configFor(plugin, input.specData) }];

    for (const run of runs) {
      const ctx: TransitionContext = {
        before,
        spec: input.spec,
        specData: input.specData,
        ...(run.serviceId === undefined ? {} : { serviceId: run.serviceId }),
        config: run.config,
        serviceConfig,
        plugins: applied,
        log: (level, message) => log.push(`${level}: ${message}`),
        workspace: {
          write: async (path, content) => {
            const normalized = normalizePath(path);
            if (!(plugin.manifest.appendPaths ?? []).some((pattern) => matchesOwnedPath(pattern, normalized))) {
              throw new Error(`${normalized} is outside its appendPaths`);
            }
            if (files.has(normalized)) throw new Error(`${normalized} was already created in this transition`);
            files.set(normalized, { content, pluginId: id });
            created.push(normalized);
          },
        },
      };
      try {
        await transition(ctx);
      } catch (error) {
        errors.push(`${id}: transition failed — ${error instanceof Error ? error.message : String(error)}`);
        reports[id] = { created, modified: [], deleted: [], log };
        return { ordered, files: [], reports, errors };
      }
    }
    reports[id] = { created: created.sort(), modified: [], deleted: [], log };
  }

  return {
    ordered,
    files: [...files].map(([path, { content, pluginId }]) => ({ path, content, pluginId })).sort((a, b) => (a.path < b.path ? -1 : 1)),
    reports,
    errors,
  };
}
