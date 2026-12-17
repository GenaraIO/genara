import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type PluginContext } from '@genara-io/plugin-sdk';
import { renderDtos } from '../template/render-dtos.js';
import type { PluginInput } from '../template/plugin-input.js';
import { callGraphOf, type CallGraph } from './calls.js';
import {
  appModuleTs,
  controllerSpecTs,
  controllerTs,
  folderOf,
  MAIN_TS,
  moduleTs,
  NEST_CLI_JSON,
  packageJson,
  serviceSpecTs,
  serviceTs,
  TSCONFIG_BUILD_JSON,
  TSCONFIG_JSON,
} from './render.js';

// The template renders the data types a service uses, so the monolith renders every service and keeps one copy per path.
const SHARED = ['src/dto/'];

function pluginInputOf(ctx: PluginContext): PluginInput {
  const manifests = ctx.plugins.all().map((info) => info.manifest);
  const dataTypes = manifests.flatMap((manifest) =>
    (manifest.contributes.dataTypes ?? []).map((dataType) => ({ ...dataType, source: manifest.id })),
  );
  const typeMappings: NonNullable<PluginInput['typeMappings']> = {};
  for (const manifest of manifests) {
    for (const [typeId, mappings] of Object.entries(manifest.contributes.typeMappings ?? {})) {
      typeMappings[typeId] = { ...typeMappings[typeId], ...mappings };
    }
  }
  return {
    inputVersion: 1,
    ...(dataTypes.length > 0 ? { dataTypes } : {}),
    ...(Object.keys(typeMappings).length > 0 ? { typeMappings } : {}),
  };
}

async function sharedFilesOf(ctx: PluginContext, serviceId: string): Promise<{ path: string; content: string }[]> {
  const tree = renderDtos({ serviceId, model: ctx.specData, plugins: pluginInputOf(ctx) });
  const scratch = mkdtempSync(join(tmpdir(), 'nestjs-monolith-'));
  try {
    await tree.writeToDisk(scratch);
    const root = join(scratch, readdirSync(scratch)[0]!);
    const files: { path: string; content: string }[] = [];
    for (const prefix of SHARED) {
      const dir = join(root, prefix);
      if (!existsSync(dir)) continue;
      const entries = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isFile() && !entry.name.endsWith('.regex'));
      for (const entry of entries) files.push({ path: `${prefix}${entry.name}`, content: readFileSync(join(dir, entry.name), 'utf8') });
    }
    return files.sort((left, right) => left.path.localeCompare(right.path));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

type Service = PluginContext['specData']['services'][string];

/** What a group wires itself: calls inside it stay direct, an endpoint a service outside the group calls becomes a route, and calls out of the group are listed. */
export function limitToGroup(graph: CallGraph, endpoints: PluginContext['specData']['endpoints'], memberIds: Set<string>): { graph: CallGraph; leaving: string[] } {
  const calls = new Map<string, Set<string>>();
  for (const [from, targets] of graph.calls) {
    if (memberIds.has(from)) calls.set(from, new Set([...targets].filter((target) => memberIds.has(target))));
  }
  const external = new Set(graph.external);
  const leaving: string[] = [];
  for (const [endpointId, callers] of graph.callers) {
    const target = endpoints[endpointId]?.serviceId;
    for (const caller of callers) {
      if (memberIds.has(caller) === (target !== undefined && memberIds.has(target))) continue;
      leaving.push(`${caller} -> ${endpointId}`);
      if (target !== undefined && memberIds.has(target)) external.add(endpointId);
    }
  }
  return { graph: { external, calls, callers: graph.callers }, leaving: leaving.sort() };
}

/** The services of one group as one app: a module per service, direct calls inside it, a controller only for what an actor calls. `dir` is services/<name>. */
export async function applyGroup(ctx: PluginContext, dir: string, services: Service[]): Promise<void> {
  const at = (path: string): string => `${dir}/${path}`;
  const { graph, leaving } = limitToGroup(callGraphOf(ctx.specData), ctx.specData.endpoints ?? {}, new Set(services.map((service) => service.id!)));
  if (leaving.length > 0) ctx.log('warn', `calls across the group border are not wired yet (they need an HTTP client with a service token): ${leaving.join(', ')}`);

  await ctx.workspace.write(at('package.json'), packageJson(dir.split('/').at(-1)!, ctx.specData.description));
  await ctx.workspace.write(at('tsconfig.json'), TSCONFIG_JSON);
  await ctx.workspace.write(at('tsconfig.build.json'), TSCONFIG_BUILD_JSON);
  await ctx.workspace.write(at('nest-cli.json'), NEST_CLI_JSON);
  await ctx.workspace.write(at('src/main.ts'), MAIN_TS);
  await ctx.workspace.write(at('src/app.module.ts'), appModuleTs(services));
  if (services.length === 0) return;

  const shared = new Map<string, string>();
  for (const service of services) {
    // A dangling data type of one service must not take the dtos of the others with it.
    const files = await sharedFilesOf(ctx, service.id!).catch((error: unknown) => {
      ctx.log('warn', `dtos of ${service.name} skipped: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    });
    for (const file of files) if (!shared.has(file.path)) shared.set(file.path, file.content);
  }
  for (const [path, content] of [...shared].sort(([left], [right]) => left.localeCompare(right))) await ctx.workspace.write(at(path), content);

  for (const service of services) {
    const base = at(`src/${folderOf(service)}/${folderOf(service)}`);
    const controller = controllerTs(ctx.specData, graph, service);
    await ctx.workspace.write(`${base}.service.ts`, serviceTs(ctx.specData, graph, service));
    await ctx.workspace.write(`${base}.service.spec.ts`, serviceSpecTs(service));
    await ctx.workspace.write(`${base}.module.ts`, moduleTs(ctx.specData, graph, service, controller !== null));
    if (controller !== null) {
      await ctx.workspace.write(`${base}.controller.ts`, controller);
      await ctx.workspace.write(`${base}.controller.spec.ts`, controllerSpecTs(ctx.specData, graph, service)!);
    }
  }

  const routes = [...graph.external].length;
  const endpoints = Object.keys(ctx.specData.endpoints ?? {}).length;
  const summary = `${services.length} module(s), ${routes} route(s) reachable from outside`;
  // A route exists only where a workflow draws an arrow from an actor into the endpoint; 0 or fewer than the endpoints is rarely what was meant.
  if (routes < endpoints) ctx.log('warn', `${summary}; ${endpoints} endpoint(s) in the spec. An endpoint gets a controller route only when an actor in a workflow calls it, the others stay service methods`);
  else ctx.log('info', summary);
}
