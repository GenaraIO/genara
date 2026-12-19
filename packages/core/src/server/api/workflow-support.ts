import { randomUUID } from 'node:crypto';
import { recordVersion } from '../../history';
import { buildWorkflowSnapshot } from '../../modeling/views';
import { cutElements, ELEMENT_TYPES, isPointingAt, readGraph, readRefId, type Labelled, type WorkflowGraph, type WorkflowLabels } from '../../modeling/workflow-graph';
import type { Prisma, PrismaClient } from '../../../../../services/genara-oss/prisma/genara-db/generated/prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

const toMap = <T extends { id: string }>(rows: T[], build: (row: T) => Labelled): Map<string, Labelled> => new Map(rows.map((row) => [row.id, build(row)]));

/** What the elements of a canvas can point at, with the labels the canvas shows. */
export async function readWorkflowLabels(db: Db, projectId: string): Promise<WorkflowLabels> {
  const where = { project_id: projectId };
  const [endpoints, events, processes, databases, services, tools, cronJobs] = await Promise.all([
    db.endpoint.findMany({ where, select: { id: true, method: true, path: true, service_id: true, service: { select: { name: true } } } }),
    db.event.findMany({ where, select: { id: true, name: true } }),
    db.process.findMany({ where, select: { id: true, name: true, service_id: true, service: { select: { name: true } } } }),
    db.database.findMany({ where, select: { id: true, name: true } }),
    db.service.findMany({ where, select: { id: true, name: true } }),
    db.externalTool.findMany({ where, select: { id: true, name: true } }),
    db.cronJob.findMany({ where, select: { id: true, name: true, schedule: true, timezone: true } }),
  ]);
  return {
    endpoints: toMap(endpoints, (row) => ({ label: `${row.method} ${row.path}`, detail: row.service.name, serviceId: row.service_id })),
    events: toMap(events, (row) => ({ label: row.name })),
    processes: toMap(processes, (row) => ({ label: row.name, detail: row.service.name, serviceId: row.service_id })),
    databases: toMap(databases, (row) => ({ label: row.name, detail: 'Database' })),
    services: toMap(services, (row) => ({ label: row.name, detail: 'Service', serviceId: row.id })),
    tools: toMap(tools, (row) => ({ label: row.name, detail: 'Tool' })),
    cronJobs: toMap(cronJobs, (row) => ({ label: row.name, detail: `${row.schedule} · ${row.timezone}` })),
  };
}

/** Every canvas of the project, oldest workflow first. */
export async function readProjectGraphs(db: Db, projectId: string): Promise<{ id: string; name: string; graph: WorkflowGraph }[]> {
  const rows = await db.workflow.findMany({ where: { project_id: projectId }, orderBy: { created_at: 'asc' } });
  return rows.map((row) => ({ id: row.id, name: row.name, graph: readGraph(row) }));
}

/** The workflows whose canvas holds an element that points at one of the ids. */
export async function findDrawingRows(db: Db, projectId: string, ids: string[]): Promise<{ id: string; name: string }[]> {
  if (ids.length === 0) return [];
  const wanted = new Set(ids);
  const graphs = await readProjectGraphs(db, projectId);
  return graphs.filter(({ graph }) => Object.values(graph.elements).some((fields) => isPointingAt(fields, wanted))).map(({ id, name }) => ({ id, name }));
}

/** Takes every element that points at one of the ids, and the arrows on it, out of all canvases; each changed workflow gets a new canvas version and a history entry. */
export async function cutDrawnElements(tx: Prisma.TransactionClient, projectId: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const wanted = new Set(ids);
  let changed = 0;
  for (const row of await tx.workflow.findMany({ where: { project_id: projectId }, orderBy: { created_at: 'asc' } })) {
    const { graph, count } = cutElements(readGraph(row), (fields) => isPointingAt(fields, wanted));
    if (count === 0) continue;
    const updated = await tx.workflow.update({
      where: { id: row.id },
      data: { elements: graph.elements as Prisma.InputJsonValue, connectors: graph.connectors as Prisma.InputJsonValue, canvas_version: { increment: 1 }, updated_at: new Date() },
    });
    await recordVersion(tx, { projectId, entityType: 'WORKFLOW', entityId: row.id, entityName: row.name, action: 'UPDATED', state: buildWorkflowSnapshot(updated) });
    changed += 1;
  }
  return changed;
}

/** Writes the canvas and one UPDATED entry; with an expected version only while nobody wrote it since, otherwise null and nothing is written. */
export async function writeCanvas(tx: Prisma.TransactionClient, projectId: string, workflowId: string, graph: WorkflowGraph, expected?: number) {
  const { count } = await tx.workflow.updateMany({
    where: { id: workflowId, project_id: projectId, ...(expected === undefined ? {} : { canvas_version: expected }) },
    data: { elements: graph.elements as Prisma.InputJsonValue, connectors: graph.connectors as Prisma.InputJsonValue, canvas_version: { increment: 1 }, updated_at: new Date() },
  });
  if (count === 0) return null;
  const updated = await tx.workflow.findUniqueOrThrow({ where: { id: workflowId } });
  await recordVersion(tx, { projectId, entityType: 'WORKFLOW', entityId: workflowId, entityName: updated.name, action: 'UPDATED', state: buildWorkflowSnapshot(updated) });
  return updated;
}

/** An empty workflow and its CREATED entry. */
export async function createWorkflowRow(tx: Prisma.TransactionClient, projectId: string, name: string, description: string) {
  const now = new Date();
  const row = await tx.workflow.create({ data: { id: randomUUID(), project_id: projectId, name, description, elements: {}, connectors: {}, created_at: now, updated_at: now } });
  await recordVersion(tx, { projectId, entityType: 'WORKFLOW', entityId: row.id, entityName: name, action: 'CREATED', state: buildWorkflowSnapshot(row) });
  return row;
}

/** Drops elements whose target is gone or foreign, and every arrow on one: a restore must never bring back access onto a foreign id. */
export async function keepProjectRefs(tx: Prisma.TransactionClient, projectId: string, graph: WorkflowGraph): Promise<WorkflowGraph> {
  const wanted = (type: string) => Object.values(graph.elements).flatMap((fields) => (fields.type === type ? [readRefId(fields)] : [])).filter((id): id is string => !!id);
  const where = (type: string) => ({ id: { in: wanted(type) }, project_id: projectId });
  const select = { id: true } as const;
  const [endpoints, events, processes, databases, services, tools, cronJobs] = await Promise.all([
    tx.endpoint.findMany({ where: where('endpoint'), select }),
    tx.event.findMany({ where: where('event'), select }),
    tx.process.findMany({ where: where('process'), select }),
    tx.database.findMany({ where: where('database'), select }),
    tx.service.findMany({ where: where('service'), select }),
    tx.externalTool.findMany({ where: where('externalTool'), select }),
    tx.cronJob.findMany({ where: where('cronJob'), select }),
  ]);
  const alive: Record<string, Set<string>> = {
    endpoint: new Set(endpoints.map((row) => row.id)), event: new Set(events.map((row) => row.id)), process: new Set(processes.map((row) => row.id)),
    database: new Set(databases.map((row) => row.id)), service: new Set(services.map((row) => row.id)), externalTool: new Set(tools.map((row) => row.id)),
    cronJob: new Set(cronJobs.map((row) => row.id)),
  };
  const known = (ELEMENT_TYPES as readonly string[]);
  const elements = Object.fromEntries(
    Object.entries(graph.elements).filter(([, fields]) => {
      if (typeof fields.type !== 'string' || !known.includes(fields.type)) return false;
      if (fields.type === 'actor') return true;
      const ref = readRefId(fields);
      return ref !== undefined && alive[fields.type]!.has(ref);
    }),
  );
  const connectors = Object.fromEntries(Object.entries(graph.connectors).filter(([, fields]) => (fields.originId as string) in elements && (fields.destinationId as string) in elements));
  return { elements, connectors };
}
