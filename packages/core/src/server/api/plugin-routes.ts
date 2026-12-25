import { getRegistryUrl, RegistryError, readRegistryArtifact } from '../../plugins/registry';
import { buildArtifactId } from '../../plugins/pins';
import { listLocalSources, listPluginVersions, readCatalog, resolvePluginPath } from '../../plugins/sources';
import { notAvailable, notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure } from './support';

export const failRegistry = (error: RegistryError): ApiResponse => failure(error.status, error.code, { message: error.message });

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
  if (area === 'artifacts') return handleArtifacts(request);
  return null;
}
