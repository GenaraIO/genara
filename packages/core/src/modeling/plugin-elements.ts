import { listProjectElements, pickJoiningPlugins, type InstalledPlugin, type ManifestFacts, type ProjectElements } from '@genara-io/plugin-sdk';
import type { DatabaseKind, PluginElementType } from '@genara-io/model';
import type { Prisma } from '../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { getDb } from '../db';
import { readCachedArtifact } from '../plugins/registry';
import { listLocalSources } from '../plugins/sources';
import { databaseKinds } from './enum-values';

/** One element a plugin applies to, as the API gives it; config only when it has one of its own. */
export type PluginElementView = { type: PluginElementType; id: string; config?: Record<string, unknown> };

/** What a query on the installations includes to know which elements each one applies to. */
export const includeElements = {
  plugin_installation_element: { select: { element_type: true, element_id: true, config: true }, orderBy: [{ element_type: 'asc' }, { element_id: 'asc' }] },
} as const satisfies Prisma.PluginInstallationInclude;

type ElementRow = { element_type: string; element_id: string; config: unknown };

export const readElements = (row: { plugin_installation_element: ElementRow[] }): PluginElementView[] =>
  row.plugin_installation_element.map(({ element_type, element_id, config }) => ({
    type: element_type as PluginElementType,
    id: element_id,
    ...(Object.keys((config ?? {}) as object).length > 0 ? { config: config as Record<string, unknown> } : {}),
  }));

/** The rows of the elements, for the create of their installation. */
export const buildElementRows = (elements: readonly PluginElementView[]) =>
  elements.map(({ type, id, config }) => ({ element_type: type, element_id: id, config: (config ?? {}) as Prisma.InputJsonObject }));

/** The services, events, databases and cron jobs of a project, as the rules for new plugins and new elements read them. */
export async function readProjectElements(db: Prisma.TransactionClient, projectId: string): Promise<ProjectElements> {
  const query = { where: { project_id: projectId }, select: { id: true }, orderBy: { created_at: 'asc' as const } };
  const [services, events, databases, cronJobs] = await Promise.all([
    db.service.findMany(query),
    db.event.findMany(query),
    db.database.findMany({ ...query, select: { id: true, kind: true } }),
    db.cronJob.findMany(query),
  ]);
  const byId = (rows: { id: string }[]) => Object.fromEntries(rows.map(({ id }) => [id, {}]));
  return {
    ...listProjectElements({ services: byId(services), events: byId(events), cronJobs: byId(cronJobs) } as never),
    database: databases.map((row) => ({ id: row.id, kind: databaseKinds.toValue(row.kind) })),
  };
}

/** The given elements the project does not hold. */
export async function findUnknownElements(projectId: string, elements: readonly PluginElementView[]): Promise<PluginElementView[]> {
  const db = getDb();
  const pickIds = (type: PluginElementType): string[] => elements.filter((element) => element.type === type).map(({ id }) => id);
  const query = (type: PluginElementType) => ({ where: { project_id: projectId, id: { in: pickIds(type) } }, select: { id: true } });
  const found: Record<PluginElementType, { id: string }[]> = {
    service: await db.service.findMany(query('service')),
    event: await db.event.findMany(query('event')),
    database: await db.database.findMany(query('database')),
    cronJob: await db.cronJob.findMany(query('cronJob')),
    externalTool: await db.externalTool.findMany(query('externalTool')),
    field: await db.field.findMany(query('field')),
  };
  return elements.filter(({ type, id }) => !found[type].some((row) => row.id === id));
}

export type InstalledRow = { id: string; pluginId: string; plugin: InstalledPlugin & { appliesTo: PluginElementView[] } };

/**
 * The installed plugins of a project with their manifests, read without the network: a local plugin of the same id, else the
 * pinned version in the cache under GENARA_HOME, which an install fills. A caller that read the catalog hands it over for the rest;
 * a plugin found nowhere is known only by what it applies to.
 */
export async function readInstalledPlugins(projectId: string, catalog?: ReadonlyMap<string, ManifestFacts>): Promise<InstalledRow[]> {
  const rows = await getDb().pluginInstallation.findMany({ where: { project_id: projectId }, include: includeElements, orderBy: { created_at: 'asc' } });
  if (rows.length === 0) return [];
  const local = new Map((await listLocalSources()).map((source) => [source.manifest.id, source.manifest as ManifestFacts]));
  return rows.map((row) => {
    const appliesTo = readElements(row);
    const manifest = local.get(row.plugin_id) ?? (readCachedArtifact(row.plugin_id, row.version)?.manifest as ManifestFacts | undefined) ?? catalog?.get(row.plugin_id);
    return { id: row.id, pluginId: row.plugin_id, plugin: { manifest: manifest ?? { id: row.plugin_id, appliesTo: [...new Set(appliesTo.map(({ type }) => type))] }, appliesTo } };
  });
}

type NewElement = { type: keyof ProjectElements; id: string; kind?: DatabaseKind };

/**
 * Prepares the plugins of a project for a new element: the returned step runs in the transaction that creates the element and
 * gives it to every plugin that has all others of its type. The manifests are read before, so the transaction stays short.
 */
export async function planElementJoin(projectId: string): Promise<(tx: Prisma.TransactionClient, element: NewElement) => Promise<void>> {
  const installed = await readInstalledPlugins(projectId);
  return async (tx, element) => {
    if (installed.length === 0) return;
    const elements = await readProjectElements(tx, projectId);
    const joining = pickJoiningPlugins(installed.map(({ id, plugin }) => ({ ...plugin, id })), element, elements);
    if (joining.length > 0) await tx.pluginInstallationElement.createMany({ data: joining.map(({ id }) => ({ plugin_installation_id: id, element_type: element.type, element_id: element.id })) });
  };
}

/** Gives a copy of an element the plugins and settings of the original. */
export async function copyElementPlugins(tx: Prisma.TransactionClient, projectId: string, fromId: string, toId: string): Promise<void> {
  const rows = await tx.pluginInstallationElement.findMany({ where: { element_id: fromId, plugin_installation: { project_id: projectId } } });
  if (rows.length > 0) await tx.pluginInstallationElement.createMany({ data: rows.map((row) => ({ ...row, element_id: toId, config: row.config as Prisma.InputJsonValue })) });
}

/** Takes elements that are going out of every plugin; the plugins stay installed. */
export async function dropElementsFromPlugins(tx: Prisma.TransactionClient, projectId: string, ids: string[]): Promise<void> {
  if (ids.length > 0) await tx.pluginInstallationElement.deleteMany({ where: { element_id: { in: ids }, plugin_installation: { project_id: projectId } } });
}

/** Takes the fields that are gone out of every plugin, after a data type lost some or went itself. */
export async function dropLostFields(tx: Prisma.TransactionClient, projectId: string): Promise<void> {
  const refined = await tx.pluginInstallationElement.findMany({ where: { element_type: 'field', plugin_installation: { project_id: projectId } }, select: { element_id: true } });
  if (refined.length === 0) return;
  const ids = refined.map((row) => row.element_id);
  const left = new Set((await tx.field.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((row) => row.id));
  await dropElementsFromPlugins(tx, projectId, ids.filter((id) => !left.has(id)));
}
