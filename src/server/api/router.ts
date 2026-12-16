import { handleAccessControl } from './access-control';
import { handleCollections } from './collections';
import { handleCronJobs } from './cron-jobs';
import { handleDataTypes } from './data-types';
import { handleDatabases } from './databases';
import { handleEnums } from './enums';
import { handleEnvironmentVariables } from './environment-variables';
import { handleEvents } from './events';
import { handleExternalTools } from './external-tools';
import { handleGeneratorRoutes } from './generator-routes';
import { handleHistory } from './history';
import { handleMcpServerRoutes } from './mcp-server-routes';
import { handleModelRoutes } from './model-routes';
import { handlePluginRoutes } from './plugin-routes';
import { listProjectProcesses } from './processes';
import { handleProjectExport } from './project-export-routes';
import { handleProjectPlugins } from './project-plugin-routes';
import { handleProjectRoot } from './projects';
import { handleRuleSets } from './rule-sets';
import { handleSearch } from './search';
import { handleServices } from './services';
import { handleTables } from './tables';
import { handleWorkflows } from './workflows';
import { findLiveProject, type ProjectRow } from './support';
import { notAvailable, notFound, type ApiRequest, type ApiResponse } from './respond';

type AreaHandler = (request: ApiRequest, project: ProjectRow) => Promise<ApiResponse | null>;

// The project-wide process list is the only process route outside a service.
const handleProcessList: AreaHandler = async (request, project) => (request.method === 'GET' && request.segments.length === 0 ? listProjectProcesses(project) : null);

const AREA_HANDLERS: Record<string, AreaHandler> = {
  services: handleServices,
  'data-types': handleDataTypes,
  processes: handleProcessList,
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
  workflows: handleWorkflows,
  'access-control': handleAccessControl,
  plugins: handleProjectPlugins,
  export: handleProjectExport,
};

// The areas under project/<slug or id>/ that a module answers; the project is resolved once for all of them.
async function handleProjectArea(request: ApiRequest): Promise<ApiResponse | null> {
  const [key, area, ...rest] = request.segments;
  // Own keys only, so a path segment like "constructor" is no area.
  const handler = area && Object.hasOwn(AREA_HANDLERS, area) ? AREA_HANDLERS[area] : undefined;
  if (!key || !handler) return null;
  const project = await findLiveProject(key);
  if (!project) return notFound('ERR_PROJECT_NOT_FOUND');
  return handler({ ...request, segments: rest }, project);
}

/** One entrance for every service route of the UI; what no module answers says so instead of faking data. */
export async function handleApiRequest(request: ApiRequest): Promise<ApiResponse> {
  const [service, ...segments] = request.segments;
  const scoped = { ...request, segments };
  if (service === 'project') return (await handleProjectRoot(scoped)) ?? (await handleProjectArea(scoped)) ?? notAvailable();
  if (service === 'history') return (await handleHistory(scoped)) ?? notAvailable();
  if (service === 'plugin') return (await handlePluginRoutes(scoped)) ?? notAvailable();
  if (service === 'generator') return (await handleGeneratorRoutes(scoped)) ?? notAvailable();
  if (service === 'model') return (await handleModelRoutes(scoped)) ?? notAvailable();
  if (service === 'mcp-servers') return (await handleMcpServerRoutes(scoped)) ?? notAvailable();
  return notAvailable();
}
