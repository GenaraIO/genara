import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { getLocalDb } from '../../db';
import { scanLocalPath } from '../../plugins/sources';
import { created, notFound, ok, readString, type ApiRequest, type ApiResponse } from './respond';
import { failure } from './support';

async function readLocalRows() {
  const rows = await getLocalDb().localPlugin.findMany({ orderBy: { created_at: 'asc' } });
  return rows.map((row) => ({ id: row.id, path: row.path, kind: row.kind, pluginId: row.plugin_id, plugins: scanLocalPath(row.path, row.id).map((source) => ({ id: source.manifest.id, version: source.manifest.version })) }));
}

async function addLocalPlugin(request: ApiRequest): Promise<ApiResponse> {
  const location = readString(request.body.path).trim();
  if (location === '') return failure(400, 'ERR_LOCAL_PLUGIN_PATH_REQUIRED');
  const resolved = path.resolve(location);
  if (!existsSync(resolved)) return failure(400, 'ERR_LOCAL_PLUGIN_PATH_MISSING', { path: resolved });
  // A plugin folder, or a folder of plugin folders.
  if (!statSync(resolved).isDirectory() || (request.body.kind !== undefined && request.body.kind !== 'directory')) return failure(400, 'ERR_LOCAL_PLUGIN_NOT_A_DIRECTORY', { path: resolved });
  const kind = 'directory';
  const found = scanLocalPath(resolved);
  if (found.length === 0) return failure(400, 'ERR_LOCAL_PLUGIN_NOT_A_PLUGIN', { path: resolved });
  const taken = await getLocalDb().localPlugin.findFirst({ where: { path: resolved } });
  if (taken) return failure(409, 'ERR_LOCAL_PLUGIN_EXISTS', { id: taken.id });
  const row = await getLocalDb().localPlugin.create({ data: { id: randomUUID(), path: resolved, kind, plugin_id: found.length === 1 ? found[0]!.manifest.id : null, created_at: new Date() } });
  return created({ id: row.id, path: row.path, kind: row.kind, pluginId: row.plugin_id, plugins: found.map((source) => ({ id: source.manifest.id, version: source.manifest.version })) });
}

/** What only this computer knows: the local plugins on disk. */
export async function handleLocalRoutes(request: ApiRequest): Promise<ApiResponse | null> {
  const [area, id, ...rest] = request.segments;
  if (area !== 'plugins' || rest.length > 0) return null;
  if (!id && request.method === 'GET') return ok(await readLocalRows());
  if (!id && request.method === 'POST') return addLocalPlugin(request);
  if (id && request.method === 'DELETE') {
    const { count } = await getLocalDb().localPlugin.deleteMany({ where: { id } });
    return count > 0 ? ok() : notFound('ERR_LOCAL_PLUGIN_NOT_FOUND');
  }
  return null;
}
