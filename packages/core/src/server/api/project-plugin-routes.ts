import { z } from 'zod';
import type { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { getDb } from '../../db';
import { buildArtifactId } from '../../plugins/pins';
import { listPluginVersions, readCatalog, resolvePluginPath } from '../../plugins/sources';
import { updatePluginSchema } from '../../schemas/plugin';
import { failRegistry } from './plugin-routes';
import { notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, validateBody, type ProjectRow } from './support';

type UpdateInput = z.infer<typeof updatePluginSchema>;
type Row = Awaited<ReturnType<typeof readRows>>[number];
type CatalogManifest = { id: string; version: string; dependencies?: Record<string, string>; conflictsWith?: string[]; target?: string; contributes?: { options?: { key: string; initial?: unknown }[]; rules?: { id: string }[] } };
type StoredConfig = { options?: Record<string, unknown>; rules?: Record<string, unknown> };

const readRows = (projectId: string) => getDb().pluginInstallation.findMany({ where: { project_id: projectId }, orderBy: { created_at: 'asc' } });

const readList = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((entry): entry is string => typeof entry === 'string') : []);

function buildInstallation(row: Row) {
  const config = (row.config ?? {}) as StoredConfig;
  return {
    pluginId: buildArtifactId(row.plugin_id),
    pluginPath: row.plugin_id,
    enabled: row.enabled,
    config: { options: config.options ?? {}, rules: config.rules ?? {} },
    serviceIds: readList(row.service_ids),
    cronJobIds: readList(row.cron_job_ids),
    databaseIds: readList(row.database_ids),
    toolIds: readList(row.tool_ids),
    serviceConfig: row.service_config ?? {},
    updatedAt: row.updated_at.toISOString(),
    version: row.version,
  };
}

// A scope names ids of the project; naming every one stores the empty list, which keeps meaning "all".
async function normalizeScope(projectId: string, ids: string[] | undefined, kind: 'service' | 'cronJob' | 'database' | 'externalTool'): Promise<string[] | undefined | null> {
  if (ids === undefined) return undefined;
  const unique = [...new Set(ids)];
  const db = getDb();
  const where = { project_id: projectId };
  const known = new Set((await (kind === 'service' ? db.service.findMany({ where, select: { id: true } }) : kind === 'cronJob' ? db.cronJob.findMany({ where, select: { id: true } }) : kind === 'database' ? db.database.findMany({ where, select: { id: true } }) : db.externalTool.findMany({ where, select: { id: true } }))).map((row) => row.id));
  if (unique.some((id) => !known.has(id))) return null;
  return kind === 'service' && unique.length > 0 && unique.length === known.size ? [] : unique;
}

function mergeConfig(manifest: CatalogManifest, stored: unknown, patch: UpdateInput['config']): StoredConfig | null {
  const current = (stored ?? {}) as StoredConfig;
  const optionKeys = new Set((manifest.contributes?.options ?? []).map((option) => option.key));
  const ruleIds = new Set((manifest.contributes?.rules ?? []).map((rule) => rule.id));
  const options = { ...(current.options ?? {}), ...(patch?.options ?? {}) };
  const rules = { ...(current.rules ?? {}), ...(patch?.rules ?? {}) };
  if (Object.keys(patch?.options ?? {}).some((key) => !optionKeys.has(key)) || Object.keys(patch?.rules ?? {}).some((key) => !ruleIds.has(key))) return null;
  return { options, rules };
}

// Only for the version the manifest belongs to: an older one may not know the option, and an upgrade would then switch it on.
const readInitialConfig = (manifest: CatalogManifest, version = manifest.version): StoredConfig =>
  version === manifest.version ? { options: Object.fromEntries((manifest.contributes?.options ?? []).filter((option) => option.initial !== undefined).map((option) => [option.key, option.initial])) } : {};

const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

// Hard dependencies the project has no row for, transitively; an enabled one is not pulled twice.
function findDependencies(path: string, catalog: Map<string, CatalogManifest>, known: Set<string>): { pulled: CatalogManifest[]; missing: string[] } {
  const pulled: CatalogManifest[] = [];
  const missing: string[] = [];
  const seen = new Set([path]);
  const pending = Object.keys(catalog.get(path)?.dependencies ?? {});
  while (pending.length > 0) {
    const id = pending.shift()!;
    if (seen.has(id) || known.has(id)) continue;
    seen.add(id);
    const dependency = catalog.get(id);
    if (!dependency) missing.push(id);
    else {
      pulled.push(dependency);
      pending.push(...Object.keys(dependency.dependencies ?? {}));
    }
  }
  return { pulled, missing };
}

// Every enabled plugin that builds on this one, transitively.
function findDependents(path: string, catalog: Map<string, CatalogManifest>, enabled: Set<string>): string[] {
  const requiredBy = new Set<string>();
  const pending = [path];
  while (pending.length > 0) {
    const lost = pending.pop()!;
    for (const id of enabled) {
      if (id === path || requiredBy.has(id) || !(lost in (catalog.get(id)?.dependencies ?? {}))) continue;
      requiredBy.add(id);
      pending.push(id);
    }
  }
  return [...requiredBy].sort();
}

async function updateInstallation(project: ProjectRow, reference: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updatePluginSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const path = await resolvePluginPath(reference);
  const { rows: catalogRows, registryError } = await readCatalog();
  const catalog = new Map(catalogRows.map((row) => [(row.path ?? row.id) as string, row as unknown as CatalogManifest]));
  const manifest = catalog.get(path);
  if (!manifest) return registryError ? failRegistry(registryError) : notFound('ERR_PLUGIN_NOT_FOUND');

  const db = getDb();
  const existing = await db.pluginInstallation.findUnique({ where: { project_id_plugin_id: { project_id: project.id, plugin_id: path } } });
  if (input.version && input.version !== existing?.version) {
    const { versions } = await listPluginVersions(path);
    const found = versions.find((row) => row.version === input.version);
    if (!found) return failure(400, 'ERR_PLUGIN_VERSION_INVALID');
    if (found.yanked) return failure(400, 'ERR_PLUGIN_VERSION_YANKED');
  }
  const [serviceIds, cronJobIds, databaseIds, toolIds] = await Promise.all([
    normalizeScope(project.id, input.serviceIds, 'service'),
    normalizeScope(project.id, input.cronJobIds, 'cronJob'),
    normalizeScope(project.id, input.databaseIds, 'database'),
    normalizeScope(project.id, input.toolIds, 'externalTool'),
  ]);
  if (serviceIds === null) return failure(400, 'ERR_PLUGIN_SERVICE_SCOPE_INVALID');
  if (cronJobIds === null) return failure(400, 'ERR_PLUGIN_CRON_JOB_SCOPE_INVALID');
  if (databaseIds === null) return failure(400, 'ERR_PLUGIN_DATABASE_SCOPE_INVALID');
  if (toolIds === null) return failure(400, 'ERR_PLUGIN_TOOL_SCOPE_INVALID');

  const rows = await readRows(project.id);
  const installed = new Set(rows.map((row) => row.plugin_id));
  const enabled = new Set(rows.filter((row) => row.enabled).map((row) => row.plugin_id));
  const wasEnabled = existing?.enabled ?? false;
  // A fresh install without `enabled` switches the plugin on; an existing one keeps its state.
  const willBeEnabled = input.enabled ?? (existing ? wasEnabled : true);

  let pulled: CatalogManifest[] = [];
  if (willBeEnabled) {
    const found = findDependencies(path, catalog, wasEnabled ? installed : enabled);
    if (found.missing.length > 0 && !wasEnabled) return failure(400, 'ERR_PLUGIN_DEPENDENCY_MISSING', { pluginId: path, missing: found.missing });
    pulled = found.pulled;
    const active = [...enabled].map((id) => catalog.get(id)).filter((entry): entry is CatalogManifest => entry !== undefined);
    const clash = pulled.map((dependency) => active.find((entry) => (entry.conflictsWith ?? []).includes(dependency.id) || (dependency.conflictsWith ?? []).includes(entry.id))).find((entry) => entry !== undefined);
    if (clash && !wasEnabled) return failure(400, 'ERR_PLUGIN_DEPENDENCY_CONFLICT', { pluginId: path, conflictsWith: clash.id });
    if (!wasEnabled) {
      const rival = active.find((entry) => (entry.conflictsWith ?? []).includes(path) || (manifest.conflictsWith ?? []).includes(entry.id));
      if (rival) return failure(400, 'ERR_PLUGIN_CONFLICT', { pluginId: path, conflictsWith: rival.id });
    }
  }
  let alsoDisable: string[] = [];
  if (!willBeEnabled && wasEnabled) {
    const requiredBy = findDependents(path, catalog, enabled);
    alsoDisable = (input.alsoDisable ?? []).filter((id) => requiredBy.includes(id));
    const decided = new Set([...alsoDisable, ...(input.keep ?? [])]);
    if (requiredBy.some((id) => !decided.has(id))) return failure(400, 'ERR_PLUGIN_DEPENDENCY_REQUIRED_BY', { pluginId: path, requiredBy });
  }

  const config = mergeConfig(manifest, existing ? existing.config : readInitialConfig(manifest, input.version), input.config);
  if (!config) return failure(400, 'ERR_PLUGIN_CONFIG_INVALID');
  const serviceConfig = { ...((existing?.service_config ?? {}) as Record<string, unknown>) };
  for (const [serviceId, value] of Object.entries(input.serviceConfig ?? {})) {
    if (Object.keys(value.options ?? {}).length === 0 && Object.keys(value.rules ?? {}).length === 0) delete serviceConfig[serviceId];
    else serviceConfig[serviceId] = value;
  }

  const now = new Date();
  const scope = serviceIds ?? readList(existing?.service_ids);
  const saved = await db.$transaction(async (tx) => {
    for (const id of alsoDisable) await tx.pluginInstallation.updateMany({ where: { project_id: project.id, plugin_id: id }, data: { enabled: false, updated_at: now } });
    for (const dependency of pulled) {
      await tx.pluginInstallation.upsert({
        where: { project_id_plugin_id: { project_id: project.id, plugin_id: dependency.id } },
        create: { id: crypto.randomUUID(), project_id: project.id, plugin_id: dependency.id, version: dependency.version, enabled: true, config: asJson(readInitialConfig(dependency)), service_ids: asJson((dependency.target ?? 'service') === 'service' ? scope : []), cron_job_ids: [], database_ids: [], tool_ids: [], created_at: now, updated_at: now },
        update: { enabled: true, updated_at: now },
      });
    }
    return tx.pluginInstallation.upsert({
      where: { project_id_plugin_id: { project_id: project.id, plugin_id: path } },
      create: { id: crypto.randomUUID(), project_id: project.id, plugin_id: path, version: input.version ?? manifest.version, enabled: willBeEnabled, config: asJson(config), service_ids: asJson(serviceIds ?? []), cron_job_ids: asJson(cronJobIds ?? []), database_ids: asJson(databaseIds ?? []), tool_ids: asJson(toolIds ?? []), service_config: asJson(serviceConfig), created_at: now, updated_at: now },
      update: {
        enabled: willBeEnabled,
        config: asJson(config),
        service_config: asJson(serviceConfig),
        updated_at: now,
        ...(input.version ? { version: input.version } : {}),
        ...(serviceIds ? { service_ids: asJson(serviceIds) } : {}),
        ...(cronJobIds ? { cron_job_ids: asJson(cronJobIds) } : {}),
        ...(databaseIds ? { database_ids: asJson(databaseIds) } : {}),
        ...(toolIds ? { tool_ids: asJson(toolIds) } : {}),
      },
    });
  });
  const view = buildInstallation(saved);
  return ok(pulled.length > 0 ? { ...view, alsoEnabled: pulled.map((dependency) => buildArtifactId(dependency.id)) } : view);
}

// An enabled plugin takes every plugin that builds on it along: they stay installed, disabled.
async function removeInstallation(project: ProjectRow, reference: string): Promise<ApiResponse> {
  const path = await resolvePluginPath(reference);
  const db = getDb();
  const where = { project_id_plugin_id: { project_id: project.id, plugin_id: path } };
  const existing = await db.pluginInstallation.findUnique({ where });
  if (!existing) return notFound('ERR_PLUGIN_NOT_FOUND');
  let alsoDisabled: string[] = [];
  if (existing.enabled) {
    const { rows: catalogRows } = await readCatalog();
    const catalog = new Map(catalogRows.map((row) => [(row.path ?? row.id) as string, row as unknown as CatalogManifest]));
    alsoDisabled = findDependents(path, catalog, new Set((await readRows(project.id)).filter((row) => row.enabled).map((row) => row.plugin_id)));
  }
  const now = new Date();
  await db.$transaction(async (tx) => {
    for (const id of alsoDisabled) await tx.pluginInstallation.updateMany({ where: { project_id: project.id, plugin_id: id }, data: { enabled: false, updated_at: now } });
    await tx.pluginInstallation.delete({ where });
  });
  return ok({ pluginId: buildArtifactId(path), version: existing.version, alsoDisabled: alsoDisabled.map(buildArtifactId) });
}

/** The installations of one project: list, install or enable, configure, pin a version, scope. */
export async function handleProjectPlugins(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  if (request.segments.length === 0) return request.method === 'GET' ? ok((await readRows(project.id)).map(buildInstallation)) : null;
  if (request.segments.length === 2 && (request.method === 'PATCH' || request.method === 'PUT')) return updateInstallation(project, request.segments.join('/'), request);
  if (request.segments.length === 2 && request.method === 'DELETE') return removeInstallation(project, request.segments.join('/'));
  return null;
}
