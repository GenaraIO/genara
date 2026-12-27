import { z } from 'zod';
import type { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { getDb } from '../../db';
import { buildScopeCreate, buildScopeUpdate, includeScope, readScope } from '../../modeling/plugin-scopes';
import { buildArtifactId } from '../../plugins/pins';
import { listPluginVersions, readCatalog, resolvePluginPath } from '../../plugins/sources';
import { removePluginQuerySchema, updatePluginSchema } from '../../schemas/plugin';
import { failRegistry } from './plugin-routes';
import { notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, validateBody, type ProjectRow } from './support';

type UpdateInput = z.infer<typeof updatePluginSchema>;
type Row = Awaited<ReturnType<typeof readRows>>[number];
type CatalogManifest = { id: string; version: string; dependencies?: Record<string, string>; conflictsWith?: string[]; target?: string; contributes?: { options?: { key: string; initial?: unknown }[]; rules?: { id: string }[] } };
type StoredConfig = { options?: Record<string, unknown>; rules?: Record<string, unknown> };

const readRows = (projectId: string) => getDb().pluginInstallation.findMany({ where: { project_id: projectId }, include: includeScope, orderBy: { created_at: 'asc' } });

function buildInstallation(row: Row) {
  const config = (row.config ?? {}) as StoredConfig;
  return {
    pluginId: buildArtifactId(row.plugin_id),
    pluginPath: row.plugin_id,
    // Every row is an installed plugin; older clients still read the flag.
    enabled: true,
    config: { options: config.options ?? {}, rules: config.rules ?? {} },
    ...readScope(row),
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

// Hard dependencies the project has no row for, transitively.
function findDependencies(path: string, catalog: Map<string, CatalogManifest>, installed: Set<string>): { pulled: CatalogManifest[]; missing: string[] } {
  const pulled: CatalogManifest[] = [];
  const missing: string[] = [];
  const seen = new Set([path]);
  const pending = Object.keys(catalog.get(path)?.dependencies ?? {});
  while (pending.length > 0) {
    const id = pending.shift()!;
    if (seen.has(id) || installed.has(id)) continue;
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

// Every installed plugin that builds on this one, transitively.
function findDependents(path: string, catalog: Map<string, CatalogManifest>, installed: Iterable<string>): string[] {
  const ids = [...installed];
  const requiredBy = new Set<string>();
  const pending = [path];
  while (pending.length > 0) {
    const lost = pending.pop()!;
    for (const id of ids) {
      if (id === path || requiredBy.has(id) || !(lost in (catalog.get(id)?.dependencies ?? {}))) continue;
      requiredBy.add(id);
      pending.push(id);
    }
  }
  return [...requiredBy].sort();
}

const indexCatalog = (rows: Awaited<ReturnType<typeof readCatalog>>['rows']) => new Map(rows.map((row) => [(row.path ?? row.id) as string, row as unknown as CatalogManifest]));

const conflicts = (left: CatalogManifest, right: CatalogManifest): boolean => (left.conflictsWith ?? []).includes(right.id) || (right.conflictsWith ?? []).includes(left.id);

async function updateInstallation(project: ProjectRow, reference: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updatePluginSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  if (input.enabled === false) return switchOffInstallation(project, reference, input);
  const path = await resolvePluginPath(reference);
  const { rows: catalogRows, registryError } = await readCatalog();
  const catalog = indexCatalog(catalogRows);
  const manifest = catalog.get(path);
  if (!manifest) return registryError ? failRegistry(registryError) : notFound('ERR_PLUGIN_NOT_FOUND');

  const db = getDb();
  const existing = await db.pluginInstallation.findUnique({ where: { project_id_plugin_id: { project_id: project.id, plugin_id: path } }, include: includeScope });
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

  let pulled: CatalogManifest[] = [];
  // A new plugin brings its dependencies along; a new version of one brings what the release gained.
  if (!existing || input.version !== undefined) {
    const installed = new Set((await readRows(project.id)).map((row) => row.plugin_id));
    const active = [...installed].map((id) => catalog.get(id)).filter((entry): entry is CatalogManifest => entry !== undefined);
    const findClash = (candidate: CatalogManifest) => active.find((entry) => entry.id !== path && conflicts(entry, candidate));
    const found = findDependencies(path, catalog, installed);
    if (!existing) {
      if (found.missing.length > 0) return failure(400, 'ERR_PLUGIN_DEPENDENCY_MISSING', { pluginId: path, missing: found.missing });
      const clash = found.pulled.map(findClash).find((entry) => entry !== undefined);
      if (clash) return failure(400, 'ERR_PLUGIN_DEPENDENCY_CONFLICT', { pluginId: path, conflictsWith: clash.id });
      const rival = findClash(manifest);
      if (rival) return failure(400, 'ERR_PLUGIN_CONFLICT', { pluginId: path, conflictsWith: rival.id });
    }
    pulled = found.pulled.filter((dependency) => !findClash(dependency));
  }

  const config = mergeConfig(manifest, existing ? existing.config : readInitialConfig(manifest, input.version), input.config);
  if (!config) return failure(400, 'ERR_PLUGIN_CONFIG_INVALID');
  const serviceConfig = { ...((existing?.service_config ?? {}) as Record<string, unknown>) };
  for (const [serviceId, value] of Object.entries(input.serviceConfig ?? {})) {
    if (Object.keys(value.options ?? {}).length === 0 && Object.keys(value.rules ?? {}).length === 0) delete serviceConfig[serviceId];
    else serviceConfig[serviceId] = value;
  }

  const now = new Date();
  const scope = serviceIds ?? (existing ? readScope(existing).serviceIds : []);
  const saved = await db.$transaction(async (tx) => {
    for (const dependency of pulled) {
      await tx.pluginInstallation.upsert({
        where: { project_id_plugin_id: { project_id: project.id, plugin_id: dependency.id } },
        create: { id: crypto.randomUUID(), project_id: project.id, plugin_id: dependency.id, version: dependency.version, config: asJson(readInitialConfig(dependency)), ...buildScopeCreate({ serviceIds: (dependency.target ?? 'service') === 'service' ? scope : [] }), created_at: now, updated_at: now },
        update: {},
      });
    }
    return tx.pluginInstallation.upsert({
      where: { project_id_plugin_id: { project_id: project.id, plugin_id: path } },
      create: { id: crypto.randomUUID(), project_id: project.id, plugin_id: path, version: input.version ?? manifest.version, config: asJson(config), ...buildScopeCreate({ serviceIds, cronJobIds, databaseIds, toolIds }), service_config: asJson(serviceConfig), created_at: now, updated_at: now },
      update: {
        config: asJson(config),
        service_config: asJson(serviceConfig),
        updated_at: now,
        ...(input.version ? { version: input.version } : {}),
        ...buildScopeUpdate({ serviceIds, cronJobIds, databaseIds, toolIds }),
      },
      include: includeScope,
    });
  });
  const view = buildInstallation(saved);
  return ok(pulled.length > 0 ? { ...view, alsoEnabled: pulled.map((dependency) => buildArtifactId(dependency.id)) } : view);
}

async function findInstalled(project: ProjectRow, reference: string) {
  const path = await resolvePluginPath(reference);
  const rows = await readRows(project.id);
  const row = rows.find((entry) => entry.plugin_id === path);
  if (!row) return null;
  return { row, requiredBy: findDependents(path, indexCatalog((await readCatalog()).rows), rows.map((entry) => entry.plugin_id)) };
}

const deleteRows = (project: ProjectRow, ids: string[]) => getDb().pluginInstallation.deleteMany({ where: { project_id: project.id, plugin_id: { in: ids } } });

const resolvePaths = async (references: string[]): Promise<Set<string>> => new Set(await Promise.all(references.map(resolvePluginPath)));

// Every plugin that builds on it goes along, except the ones to keep.
async function removeInstallation(project: ProjectRow, reference: string, request: ApiRequest): Promise<ApiResponse> {
  const query = removePluginQuerySchema.safeParse({ keep: request.query.getAll('keep') });
  if (!query.success) return failure(400, 'ERR_PLUGIN_CONFIG_INVALID');
  const found = await findInstalled(project, reference);
  if (!found) return notFound('ERR_PLUGIN_NOT_FOUND');
  const keep = await resolvePaths(query.data.keep);
  const alsoDisabled = found.requiredBy.filter((id) => !keep.has(id));
  await deleteRows(project, [found.row.plugin_id, ...alsoDisabled]);
  return ok({ pluginId: buildArtifactId(found.row.plugin_id), version: found.row.version, alsoDisabled: alsoDisabled.map(buildArtifactId) });
}

// The old switch, still sent by open tabs and older clients: off is a removal, and every dependent has to be named.
async function switchOffInstallation(project: ProjectRow, reference: string, input: UpdateInput): Promise<ApiResponse> {
  const found = await findInstalled(project, reference);
  if (!found) return notFound('ERR_PLUGIN_NOT_FOUND');
  const { row, requiredBy } = found;
  const [alsoDisable, keep] = await Promise.all([resolvePaths(input.alsoDisable ?? []), resolvePaths(input.keep ?? [])]);
  if (requiredBy.some((id) => !alsoDisable.has(id) && !keep.has(id))) return failure(400, 'ERR_PLUGIN_DEPENDENCY_REQUIRED_BY', { pluginId: row.plugin_id, requiredBy });
  await deleteRows(project, [row.plugin_id, ...requiredBy.filter((id) => alsoDisable.has(id))]);
  return ok({ ...buildInstallation(row), enabled: false });
}

/** The installations of one project: list, install, configure, pin a version, scope, remove. */
export async function handleProjectPlugins(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  if (request.segments.length === 0) return request.method === 'GET' ? ok((await readRows(project.id)).map(buildInstallation)) : null;
  if (request.segments.length === 2 && (request.method === 'PATCH' || request.method === 'PUT')) return updateInstallation(project, request.segments.join('/'), request);
  if (request.segments.length === 2 && request.method === 'DELETE') return removeInstallation(project, request.segments.join('/'), request);
  return null;
}
