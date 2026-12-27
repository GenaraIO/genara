import type { Prisma } from '../../../../services/genara-oss/prisma/project-db/generated/prisma/client';

export type PluginScope = { serviceIds: string[]; cronJobIds: string[]; databaseIds: string[]; toolIds: string[] };

/** What a query on the installations includes to know which services, cron jobs, databases and tools each one covers. */
export const includeScope = {
  plugin_installation_service: { select: { service_id: true }, orderBy: { service_id: 'asc' } },
  plugin_installation_cron_job: { select: { cron_job_id: true }, orderBy: { cron_job_id: 'asc' } },
  plugin_installation_database: { select: { database_id: true }, orderBy: { database_id: 'asc' } },
  plugin_installation_tool: { select: { external_tool_id: true }, orderBy: { external_tool_id: 'asc' } },
} as const satisfies Prisma.PluginInstallationInclude;

type ScopeRows = {
  plugin_installation_service: { service_id: string }[];
  plugin_installation_cron_job: { cron_job_id: string }[];
  plugin_installation_database: { database_id: string }[];
  plugin_installation_tool: { external_tool_id: string }[];
};

export const readScope = (row: ScopeRows): PluginScope => ({
  serviceIds: row.plugin_installation_service.map((entry) => entry.service_id),
  cronJobIds: row.plugin_installation_cron_job.map((entry) => entry.cron_job_id),
  databaseIds: row.plugin_installation_database.map((entry) => entry.database_id),
  toolIds: row.plugin_installation_tool.map((entry) => entry.external_tool_id),
});

/** The rows of a scope, for the create of its installation. */
export const buildScopeCreate = (scope: Partial<PluginScope>) => ({
  plugin_installation_service: { create: (scope.serviceIds ?? []).map((id) => ({ service_id: id })) },
  plugin_installation_cron_job: { create: (scope.cronJobIds ?? []).map((id) => ({ cron_job_id: id })) },
  plugin_installation_database: { create: (scope.databaseIds ?? []).map((id) => ({ database_id: id })) },
  plugin_installation_tool: { create: (scope.toolIds ?? []).map((id) => ({ external_tool_id: id })) },
});

/** Replaces each list that is given and leaves the others alone, for the update of an installation. */
export function buildScopeUpdate(scope: Partial<PluginScope>) {
  const rows = buildScopeCreate(scope);
  return {
    ...(scope.serviceIds ? { plugin_installation_service: { deleteMany: {}, ...rows.plugin_installation_service } } : {}),
    ...(scope.cronJobIds ? { plugin_installation_cron_job: { deleteMany: {}, ...rows.plugin_installation_cron_job } } : {}),
    ...(scope.databaseIds ? { plugin_installation_database: { deleteMany: {}, ...rows.plugin_installation_database } } : {}),
    ...(scope.toolIds ? { plugin_installation_tool: { deleteMany: {}, ...rows.plugin_installation_tool } } : {}),
  };
}

// No service and no database means "all of them", so a plugin that loses its last one is removed instead of widened.
const removeEmptied = (tx: Prisma.TransactionClient, ids: string[], empty: Prisma.PluginInstallationWhereInput) =>
  tx.pluginInstallation.deleteMany({ where: { id: { in: ids }, ...empty } });

/** Takes a service that is going out of every plugin, with the options it had there. */
export async function dropServiceFromPlugins(tx: Prisma.TransactionClient, projectId: string, serviceId: string): Promise<void> {
  for (const row of await tx.pluginInstallation.findMany({ where: { project_id: projectId }, select: { id: true, service_config: true } })) {
    const config = { ...((row.service_config ?? {}) as Prisma.JsonObject) };
    if (!Object.hasOwn(config, serviceId)) continue;
    delete config[serviceId];
    await tx.pluginInstallation.update({ where: { id: row.id }, data: { service_config: config as Prisma.InputJsonObject, updated_at: new Date() } });
  }
  const rows = await tx.pluginInstallationService.findMany({ where: { service_id: serviceId }, select: { plugin_installation_id: true } });
  await tx.pluginInstallationService.deleteMany({ where: { service_id: serviceId } });
  await removeEmptied(tx, rows.map((row) => row.plugin_installation_id), { plugin_installation_service: { none: {} } });
}

/** Takes a database that is going out of every plugin. */
export async function dropDatabaseFromPlugins(tx: Prisma.TransactionClient, databaseId: string): Promise<void> {
  const rows = await tx.pluginInstallationDatabase.findMany({ where: { database_id: databaseId }, select: { plugin_installation_id: true } });
  await tx.pluginInstallationDatabase.deleteMany({ where: { database_id: databaseId } });
  await removeEmptied(tx, rows.map((row) => row.plugin_installation_id), { plugin_installation_database: { none: {} } });
}
