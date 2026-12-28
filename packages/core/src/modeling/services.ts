import { randomUUID } from 'node:crypto';
import { getDb } from '../db';
import { recordVersion, transact } from '../history';
import { ModelingError } from './errors';
import { dropElementsFromPlugins, planElementJoin } from './plugin-elements';
import { cutElements } from '../server/api/graph-support';
import { dropServiceFromWorkloads } from '../server/api/workloads';
import { buildServiceView } from './views';

export { ModelingError };

const NAME_MAX = 100;
const BASE_URL_MAX = 200;

export type NewService = { name: string; description?: string; baseUrl?: string };


// Same rules as the SaaS project-service: a name per project is unique, a set base URL is unique, an empty one is free.
export async function createService(projectId: string, input: NewService) {
  const name = input.name.trim();
  const baseUrl = input.baseUrl?.trim() || null;
  if (name === '' || name.length > NAME_MAX) throw new ModelingError(`The name needs 1 to ${NAME_MAX} characters.`);
  if (baseUrl && baseUrl.length > BASE_URL_MAX) throw new ModelingError(`The base URL has at most ${BASE_URL_MAX} characters.`);
  const db = getDb();
  if (!(await db.project.findFirst({ where: { id: projectId, deleted_at: null }, select: { id: true } }))) throw new ModelingError('Project not found.');
  if (await db.service.findFirst({ where: { project_id: projectId, name }, select: { id: true } })) throw new ModelingError('A service with this name exists.');
  if (baseUrl && (await db.service.findFirst({ where: { project_id: projectId, base_url: baseUrl }, select: { id: true } }))) throw new ModelingError('A service with this base URL exists.');
  const now = new Date();
  const data = { id: randomUUID(), project_id: projectId, name, description: input.description?.trim() || null, base_url: baseUrl, created_at: now, updated_at: now };
  const join = await planElementJoin(projectId);
  return transact(async (tx) => {
    const service = await tx.service.create({ data });
    await join(tx, { type: 'service', id: service.id });
    recordVersion(tx, { projectId, entityType: 'SERVICE', entityId: service.id, entityName: name, action: 'CREATED', state: buildServiceView(service) });
    return service;
  });
}

// Endpoints and functions of the service go with it (cascade in the schema), and their connections and nodes with them.
export async function deleteService(projectId: string, id: string) {
  const db = getDb();
  const service = await db.service.findFirst({ where: { id, project_id: projectId } });
  if (!service) throw new ModelingError('Service not found.');
  await transact(async (tx) => {
    const [endpoints, functions] = await Promise.all([tx.endpoint.findMany({ where: { service_id: id }, select: { id: true } }), tx.serviceFunction.findMany({ where: { service_id: id }, select: { id: true } })]);
    await cutElements(tx, projectId, [...endpoints, ...functions].map((row) => row.id));
    await dropServiceFromWorkloads(tx, projectId, id);
    await dropElementsFromPlugins(tx, projectId, [id]);
    recordVersion(tx, { projectId, entityType: 'SERVICE', entityId: id, entityName: service.name, action: 'DELETED', state: null });
    await tx.service.delete({ where: { id } });
  });
  return service;
}

export async function readService(projectId: string, id: string) {
  return getDb().service.findFirst({ where: { id, project_id: projectId }, include: { _count: { select: { endpoint: true, service_function: true } } } });
}
