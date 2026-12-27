import { handleActors } from './actors';
import { handleCollections } from './collections';
import { handleConnections } from './connections';
import { handleCronJobs } from './cron-jobs';
import { handleDataTypes } from './data-types';
import { handleDatabases } from './databases';
import { handleEnums } from './enums';
import { handleEnvironmentVariables } from './environment-variables';
import { handleEvents } from './events';
import { handleExternalTools } from './external-tools';
import { handleFlows } from './flows';
import { handleFunctions } from './functions';
import { handleGeneratorRoutes } from './generator-routes';
import { handleHistory } from './history';
import { handleLocalRoutes } from './local-routes';
import { handlePluginRoutes } from './plugin-routes';
import { handleProjectExport } from './project-export-routes';
import { handleProjectPlugins } from './project-plugin-routes';
import { handleLocalProjectRoot, handleProjectRoot } from './projects';
import { handleRuleSets } from './rule-sets';
import { handleSearch } from './search';
import { handleServices } from './services';
import { handleTables } from './tables';
import { handleWorkloads } from './workloads';
import { findLiveProject, type ProjectRow } from './support';
import { notAvailable, notFound, type ApiRequest, type ApiResponse } from './respond';

type AreaHandler = (request: ApiRequest, project: ProjectRow) => Promise<ApiResponse | null>;

const AREA_HANDLERS: Record<string, AreaHandler> = {
  services: handleServices,
  'data-types': handleDataTypes,
  functions: handleFunctions,
  'cron-jobs': handleCronJobs,
  events: handleEvents,
  enums: handleEnums,
  databases: handleDatabases,
  tables: handleTables,
  collections: handleCollections,
  variables: handleEnvironmentVariables,
  'rule-sets': handleRuleSets,
  'external-tools': handleExternalTools,
  search: handleSearch,
  connections: handleConnections,
  flows: handleFlows,
  actors: handleActors,
  workloads: handleWorkloads,
  plugins: handleProjectPlugins,
};

// The same under project-local: rendering into the folder of this computer.
const LOCAL_AREA_HANDLERS: Record<string, AreaHandler> = { export: handleProjectExport };

// The areas under project/<slug or id>/ that a module answers; the project is resolved once for all of them.
async function handleProjectArea(request: ApiRequest, handlers: Record<string, AreaHandler>): Promise<ApiResponse | null> {
  const [key, area, ...rest] = request.segments;
  // Own keys only, so a path segment like "constructor" is no area.
  const handler = area && Object.hasOwn(handlers, area) ? handlers[area] : undefined;
  if (!key || !handler) return null;
  const project = await findLiveProject(key);
  if (!project) return notFound('ERR_PROJECT_NOT_FOUND');
  return handler({ ...request, segments: rest }, project);
}

/**
 * One entrance for every service route of the UI; what no module answers says so instead of faking data. A service is
 * named as the UI calls it (project) or as the model does (project-service).
 */
export async function handleApiRequest(request: ApiRequest): Promise<ApiResponse> {
  const [named, ...segments] = request.segments;
  const service = named?.replace(/-service$/, '');
  const scoped = { ...request, segments };
  if (service === 'project') return (await handleProjectRoot(scoped)) ?? (await handleProjectArea(scoped, AREA_HANDLERS)) ?? notAvailable();
  if (service === 'project-local') return (await handleLocalProjectRoot(scoped)) ?? (await handleProjectArea(scoped, LOCAL_AREA_HANDLERS)) ?? notAvailable();
  if (service === 'history') return (await handleHistory(scoped)) ?? notAvailable();
  if (service === 'local') return (await handleLocalRoutes(scoped)) ?? notAvailable();
  if (service === 'plugin') return (await handlePluginRoutes(scoped)) ?? notAvailable();
  if (service === 'generator') return (await handleGeneratorRoutes(scoped)) ?? notAvailable();
  return notAvailable();
}
