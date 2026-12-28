import { MemoryStore, renderProject } from '@genara-io/engine';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import type { ProjectSpecification } from '@genara-io/model';
import { listDefaultElements, listProjectElements, type InstalledPlugin } from '@genara-io/plugin-sdk';
import { listLocalSources, loadPluginSet, readCatalog } from './sources';

export type PluginPreview = {
  stack: { id: string; version: string; asked: boolean }[];
  files: { path: string; content: string; pluginId: string | null }[];
  failed: string[];
  logs: Record<string, string[]>;
  crashed?: string;
};

// A preview stack is a plugin and its dependencies, never a project.
const MAX_STACK = 12;

// The one service of the demonstration spec; per-service plugins run once for it.
const SERVICE_IDS = ['svc-api'];

export class PreviewError extends Error {
  constructor(readonly code: string, readonly status: number) {
    super(code);
  }
}

/** What a plugin writes, rendered against the demonstration spec into memory; nothing touches a project. */
export async function previewPlugin(pluginPath: string): Promise<PluginPreview> {
  const { rows, registryError } = await readCatalog();
  const byPath = new Map(rows.map((row) => [(row.path ?? row.id) as string, row]));
  const asked = byPath.get(pluginPath);
  if (!asked) throw new PreviewError(registryError ? registryError.code : 'ERR_PLUGIN_NOT_FOUND', registryError ? registryError.status : 404);

  const stack = [asked];
  for (let index = 0; index < stack.length; index += 1) {
    for (const dependency of Object.keys((stack[index]!.dependencies ?? {}) as Record<string, string>)) {
      const row = byPath.get(dependency);
      if (row && !stack.includes(row)) stack.push(row);
    }
    if (stack.length > MAX_STACK) throw new PreviewError('ERR_PLUGIN_PREVIEW_TOO_LARGE', 400);
  }

  const wanted = stack.map((row) => ({ id: (row.path ?? row.id) as string, version: row.version }));
  const set = await loadPluginSet(wanted, { sources: await listLocalSources() });
  const entries = wanted.map((entry) => ({ ...entry, asked: entry.id === pluginPath }));
  if (set.errors.length > 0) return { stack: entries, files: [], failed: wanted.filter((entry) => set.errors.some((error) => error.startsWith(`${entry.id}@`))).map((entry) => entry.id), logs: {} };

  const specData = structuredClone(MINI_SPEC) as ProjectSpecification;
  // The asked plugin comes first, so it takes the place of a framework or a broker before the plugins it builds on.
  const elements = listProjectElements(specData);
  const installed: InstalledPlugin[] = [];
  specData.plugins = wanted.map((entry) => {
    const manifest = set.plugins.find((plugin) => plugin.manifest.id === entry.id)?.manifest ?? {};
    const appliesTo = listDefaultElements(manifest, elements, installed);
    installed.push({ manifest, appliesTo });
    return { id: entry.id, version: entry.version, configuration: {}, appliesTo };
  });
  const style = set.plugins.find((plugin) => plugin.manifest.id === pluginPath)?.manifest.contributes.declarationStyles?.[0]?.id;
  if (style) for (const dataType of Object.values(specData.dataTypes ?? {})) Object.assign(dataType, { declarationStyle: style, declarationStylePlugin: pluginPath });

  const store = new MemoryStore();
  const result = await renderProject(store, { specData, plugins: set.plugins, serviceIds: SERVICE_IDS });
  const writers = new Map(result.rendered.map((file) => [file.path, file.pluginId]));
  const files = Object.entries(store.snapshot())
    .filter(([file]) => !file.startsWith('.genara/'))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([file, content]) => ({ path: file, content, pluginId: writers.get(file) ?? null }));
  // The reason a plugin failed is in its own log; only ids are handed on.
  const failed = wanted.filter((entry) => result.errors.some((error) => error.includes(entry.id))).map((entry) => entry.id);
  return { stack: entries, files, failed, logs: Object.fromEntries(Object.entries(result.reports).map(([id, report]) => [id, report.log])) };
}
