import { randomUUID } from 'node:crypto';
import { connectionIdOf } from '@genara-io/model';
import { z } from 'zod';
import type { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { getDb, getHistoryDb } from '../../db';
import { fromRef, toRef, type ConnectionRow } from '../../modeling/flow-graph';
import { architectures } from '../../modeling/enum-values';
import { createProject, pickFreeSlug } from '../../projects';
import { forgetProjectFolder } from '../../project-folder-db';
import { pickFreeFolder } from '../../project-folder';
import { forgetProjectSlug } from '../../project-slugs';
import { DUPLICATE_VARIABLE_MODES, duplicateProjectSchema } from '../../schemas/project';
import type { ProjectRow } from './support';

const NAME_MAX = 200;

// Every field may be left out, as the platform takes it: the copy then carries everything. A local project has no members and no git target.
export const duplicateBodySchema = duplicateProjectSchema.partial().extend({
  flows: z.boolean().default(true),
  variables: z.enum(DUPLICATE_VARIABLE_MODES).default('values'),
  repository: z.boolean().default(false),
  members: z.boolean().default(false),
});

type DuplicateParts = Pick<z.infer<typeof duplicateBodySchema>, 'flows' | 'variables'>;

/** The value with every id of the map replaced, in texts and in keys; a date stays a date. */
function renameIds<T>(value: T, ids: ReadonlyMap<string, string>): T {
  if (typeof value === 'string') return (ids.get(value) ?? value) as T;
  if (Array.isArray(value)) return value.map((entry) => renameIds(entry, ids)) as T;
  if (value === null || typeof value !== 'object' || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [ids.get(key) ?? key, renameIds(entry, ids)])) as T;
}

/** Copies every row of the model into the target with ids of its own; every reference inside follows. */
async function copyRows(tx: Prisma.TransactionClient, sourceId: string, targetId: string, parts: DuplicateParts): Promise<Map<string, string>> {
  const where = { project_id: sourceId };
  const ofPlugin = { where: { plugin_installation: where } };
  const withVariables = parts.variables !== 'none';
  const keepsValues = parts.variables === 'values';
  const rows = {
    dataTypes: await tx.dataType.findMany({ where }),
    ruleSets: await tx.ruleSet.findMany({ where }),
    enums: await tx.enumDefinition.findMany({ where }),
    fields: await tx.field.findMany({ where }),
    derivations: await tx.derivation.findMany({ where }),
    services: await tx.service.findMany({ where }),
    endpoints: await tx.endpoint.findMany({ where }),
    responses: await tx.endpointResponseAssociation.findMany({ where }),
    events: await tx.event.findMany({ where }),
    cronJobs: await tx.cronJob.findMany({ where }),
    functions: await tx.serviceFunction.findMany({ where }),
    actors: await tx.actor.findMany({ where }),
    workloads: await tx.workload.findMany({ where }),
    databases: await tx.database.findMany({ where }),
    tools: await tx.externalTool.findMany({ where }),
    tables: await tx.databaseTable.findMany({ where }),
    collections: await tx.databaseCollection.findMany({ where }),
    flows: parts.flows ? await tx.flow.findMany({ where }) : [],
    variables: withVariables ? await tx.environmentVariables.findMany({ where }) : [],
    links: withVariables ? await tx.variableServiceAssociation.findMany({ where }) : [],
    plugins: await tx.pluginInstallation.findMany({ where }),
  };
  const ids = new Map([[sourceId, targetId], ...Object.values(rows).flatMap((list) => list.map((row): [string, string] => [row.id, randomUUID()]))]);
  // The id of a connection follows its two ends, so it is derived from the new ones.
  const connections = (await tx.connection.findMany({ where })).map((row) => {
    const moved: ConnectionRow & { project_id: string } = renameIds(row, ids);
    const id = connectionIdOf(fromRef(moved), toRef(moved));
    ids.set(row.id, id);
    return { ...moved, id };
  });
  // Nulls of a JSON column are written as they were read; the generated input type has no name for that.
  const copy = (list: unknown[]) => ({ data: renameIds(list, ids) as never });

  await tx.projectTag.createMany(copy(await tx.projectTag.findMany({ where })));
  await tx.dataType.createMany(copy(rows.dataTypes));
  await tx.ruleSet.createMany(copy(rows.ruleSets));
  await tx.ruleSetSuggestion.createMany(copy(await tx.ruleSetSuggestion.findMany({ where: { rule_set: where } })));
  await tx.enumDefinition.createMany(copy(rows.enums));
  await tx.field.createMany(copy(rows.fields));
  await tx.derivation.createMany(copy(rows.derivations));
  await tx.service.createMany(copy(rows.services));
  await tx.endpoint.createMany(copy(rows.endpoints));
  await tx.endpointResponseAssociation.createMany(copy(rows.responses));
  await tx.event.createMany(copy(rows.events));
  await tx.cronJob.createMany(copy(rows.cronJobs));
  await tx.serviceFunction.createMany(copy(rows.functions));
  await tx.actor.createMany(copy(rows.actors));
  await tx.workload.createMany(copy(rows.workloads));
  await tx.workloadService.createMany(copy(await tx.workloadService.findMany({ where: { workload: where } })));
  await tx.database.createMany(copy(rows.databases));
  await tx.externalTool.createMany(copy(rows.tools));
  await tx.databaseTable.createMany(copy(rows.tables));
  await tx.databaseCollection.createMany(copy(rows.collections));
  await tx.connection.createMany({ data: connections });
  await tx.flow.createMany(copy(rows.flows));
  await tx.environmentVariables.createMany(copy(keepsValues ? rows.variables : rows.variables.map((row) => ({ ...row, value: null }))));
  await tx.variableServiceAssociation.createMany(copy(keepsValues ? rows.links : rows.links.map((row) => ({ ...row, override_value: null }))));
  await tx.pluginInstallation.createMany(copy(rows.plugins));
  await tx.pluginInstallationService.createMany(copy(await tx.pluginInstallationService.findMany(ofPlugin)));
  await tx.pluginInstallationCronJob.createMany(copy(await tx.pluginInstallationCronJob.findMany(ofPlugin)));
  await tx.pluginInstallationDatabase.createMany(copy(await tx.pluginInstallationDatabase.findMany(ofPlugin)));
  await tx.pluginInstallationTool.createMany(copy(await tx.pluginInstallationTool.findMany(ofPlugin)));
  return ids;
}

// SQLite takes a limited number of values per statement.
const HISTORY_CHUNK = 500;

/** The history as the platform copies it: without the entries of the project itself, and what the source had deleted gets an id of its own. */
async function copyHistory(sourceId: string, targetId: string, copied: ReadonlyMap<string, string>): Promise<void> {
  const rows = await getHistoryDb().entityVersion.findMany({ where: { project_id: sourceId, entity_type: { not: 'PROJECT' } }, orderBy: { created_at: 'asc' } });
  const ids = new Map(copied);
  for (const row of rows) if (!ids.has(row.entity_id)) ids.set(row.entity_id, randomUUID());
  const kept = rows.map((row) => ({ ...renameIds(row, ids), id: randomUUID(), project_id: targetId, event_id: null }));
  await getHistoryDb().$transaction(async (history) => {
    for (let start = 0; start < kept.length; start += HISTORY_CHUNK) await history.entityVersion.createMany({ data: kept.slice(start, start + HISTORY_CHUNK) as never });
  });
}

/** A new project with the model of another one, in a folder of its own; nothing of it stays when the copy fails. */
export async function copyProject(source: ProjectRow, input: z.infer<typeof duplicateBodySchema>) {
  const slug = input.slug ?? (await pickFreeSlug(`${source.slug}-copy`));
  const project = await createProject({
    name: input.name ?? `${source.name} Copy`.slice(0, NAME_MAX),
    slug,
    description: input.description ?? source.description ?? undefined,
    architecture: architectures.toValue(source.architecture),
    folder: pickFreeFolder(slug),
  });
  try {
    const ids = await getDb().$transaction((tx) => copyRows(tx, source.id, project.id, input), { timeout: 60_000 });
    await copyHistory(source.id, project.id, ids);
  } catch (error) {
    await getDb().project.delete({ where: { id: project.id } });
    await forgetProjectFolder(project.id);
    await forgetProjectSlug(project.id);
    throw error;
  }
  return project;
}
