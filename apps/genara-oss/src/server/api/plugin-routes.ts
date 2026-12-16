import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { getDb } from '../../../lib/db';
import { getRegistryUrl, RegistryError, readRegistryArtifact } from '../../../lib/plugins/registry';
import { buildArtifactId } from '../../../lib/plugins/pins';
import { listLocalSources, listPluginVersions, readCatalog, resolvePluginPath, scanLocalPath } from '../../../lib/plugins/sources';
import { created, notAvailable, notFound, ok, readString, type ApiRequest, type ApiResponse } from './respond';
import { failure } from './support';

export const failRegistry = (error: RegistryError): ApiResponse => failure(error.status, error.code, { message: error.message });

async function readLocalRows() {
  const rows = await getDb().localPlugin.findMany({ orderBy: { created_at: 'asc' } });
  return rows.map((row) => ({ id: row.id, path: row.path, kind: row.kind, pluginId: row.plugin_id, plugins: scanLocalPath(row.path, row.kind === 'archive' ? 'archive' : 'directory', row.id).map((source) => ({ id: source.manifest.id, version: source.manifest.version })) }));
}

async function addLocalPlugin(request: ApiRequest): Promise<ApiResponse> {
  const location = readString(request.body.path).trim();
  if (location === '') return failure(400, 'ERR_LOCAL_PLUGIN_PATH_REQUIRED');
  const resolved = path.resolve(location);
  if (!existsSync(resolved)) return failure(400, 'ERR_LOCAL_PLUGIN_PATH_MISSING', { path: resolved });
  const kind = statSync(resolved).isDirectory() ? 'directory' : 'archive';
  if (request.body.kind !== undefined && request.body.kind !== kind) return failure(400, 'ERR_LOCAL_PLUGIN_KIND_MISMATCH', { kind });
  const found = scanLocalPath(resolved, kind);
  if (found.length === 0) return failure(400, 'ERR_LOCAL_PLUGIN_NOT_A_PLUGIN', { path: resolved });
  const taken = await getDb().localPlugin.findFirst({ where: { path: resolved } });
  if (taken) return failure(409, 'ERR_LOCAL_PLUGIN_EXISTS', { id: taken.id });
  const row = await getDb().localPlugin.create({ data: { id: randomUUID(), path: resolved, kind, plugin_id: found.length === 1 ? found[0]!.manifest.id : null, created_at: new Date() } });
  return created({ id: row.id, path: row.path, kind: row.kind, pluginId: row.plugin_id, plugins: found.map((source) => ({ id: source.manifest.id, version: source.manifest.version })) });
}

async function readCatalogResponse(): Promise<ApiResponse> {
  const { rows, registryError } = await readCatalog();
  // A down registry fails the catalog unless local plugins give it something real to show.
  if (registryError && rows.length === 0) return failRegistry(registryError);
  return ok(rows);
}

async function handleArtifacts(request: ApiRequest): Promise<ApiResponse | null> {
  const [, namespace, name, third] = request.segments;
  if (!namespace || !name) return null;
  const pluginPath = await resolvePluginPath(`${namespace}/${name}`);
  if (request.segments.length === 3 && request.method === 'GET') {
    if (third === 'maintainer') return ok({ canMaintain: false });
    const { versions, registryError } = await listPluginVersions(pluginPath);
    if (versions.length === 0) return registryError ? failRegistry(registryError) : notFound('ERR_PLUGIN_NOT_FOUND');
    return ok(versions);
  }
  if (request.segments.length === 4 && third) {
    if (request.method !== 'GET') return notAvailable();
    const version = request.segments[3]!;
    const local = (await listLocalSources()).find((source) => source.manifest.id === pluginPath);
    if (local) return local.manifest.version === version ? ok({ packageVersion: 1, manifest: local.manifest }) : notFound('ERR_PLUGIN_VERSION_NOT_FOUND');
    try {
      const pkg = await readRegistryArtifact(buildArtifactId(pluginPath), pluginPath, version);
      return ok({ packageVersion: pkg.packageVersion, manifest: pkg.manifest });
    } catch (error) {
      if (error instanceof RegistryError) return error.status === 404 ? notFound('ERR_PLUGIN_VERSION_NOT_FOUND') : failRegistry(error);
      throw error;
    }
  }
  return null;
}

/** The plugin catalog: the registry of genara.io mirrored, with local plugins laid over it. */
export async function handlePluginRoutes(request: ApiRequest): Promise<ApiResponse | null> {
  const [area, id] = request.segments;
  if (area === 'catalog' && request.segments.length === 1 && request.method === 'GET') return readCatalogResponse();
  if (area === 'registry' && id === 'status' && request.method === 'GET') return ok({ url: getRegistryUrl() });
  if (area === 'local') {
    if (request.segments.length === 1 && request.method === 'GET') return ok(await readLocalRows());
    if (request.segments.length === 1 && request.method === 'POST') return addLocalPlugin(request);
    if (request.segments.length === 2 && request.method === 'DELETE') {
      const row = await getDb().localPlugin.findUnique({ where: { id: id! } });
      if (!row) return notFound('ERR_LOCAL_PLUGIN_NOT_FOUND');
      await getDb().localPlugin.delete({ where: { id: row.id } });
      return ok();
    }
  }
  if (area === 'artifacts') return handleArtifacts(request);
  return null;
}
