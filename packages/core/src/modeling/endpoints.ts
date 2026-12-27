import { randomUUID } from 'node:crypto';
import { getDb } from '../db';
import { recordVersion, transact } from '../history';
import type { HttpMethod } from '../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { ModelingError } from './errors';
import { buildEndpointView } from './views';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
const BODY_METHODS = ['POST', 'PUT', 'PATCH'];
const NAME_MAX = 100;
const PATH_MAX = 300;

// A path: slash, then segments of letters, digits, dashes, underscores or one :param each; no braces.
const PATH_PATTERN = /^\/([A-Za-z0-9_-]+|:[A-Za-z_][A-Za-z0-9_]*)?(\/([A-Za-z0-9_-]+|:[A-Za-z_][A-Za-z0-9_]*))*$/;

// A response line: status code, type name, optional [] for a list.
const RESPONSE_LINE = /^(\d{3})\s+([A-Za-z][A-Za-z0-9_]*)(\[\])?$/;

export type ResponseInput = { status: number; typeName: string; isArray: boolean };

/** One response per line, `200 Invoice[]`, `404 ErrorBody`; blank lines are skipped. */
export function parseResponseLines(text: string): ResponseInput[] {
  const responses: ResponseInput[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const match = RESPONSE_LINE.exec(line);
    if (!match || Number(match[1]) < 100 || Number(match[1]) > 599) throw new ModelingError(`Response "${line}" does not read like 200 TypeName, with [] for a list.`);
    responses.push({ status: Number(match[1]), typeName: match[2]!, isArray: match[3] === '[]' });
  }
  return responses;
}

const isHttpMethod = (method: string): method is HttpMethod => (HTTP_METHODS as readonly string[]).includes(method);

export type NewEndpoint = {
  name: string;
  method: string;
  path: string;
  description?: string;
  pathParam?: string;
  queryParam?: string;
  body?: string;
  header?: string;
  form?: string;
  responses?: ResponseInput[];
};

export async function createEndpoint(projectId: string, serviceId: string, input: NewEndpoint) {
  const name = input.name.trim();
  const path = input.path.trim();
  if (name === '' || name.length > NAME_MAX) throw new ModelingError(`The name needs 1 to ${NAME_MAX} characters.`);
  const { method } = input;
  if (!isHttpMethod(method)) throw new ModelingError('Unknown HTTP method.');
  if (path.length > PATH_MAX || !PATH_PATTERN.test(path)) throw new ModelingError('The path starts with / and writes each parameter as its own :name segment; braces are not allowed.');
  if ((input.body || input.form) && !BODY_METHODS.includes(method)) throw new ModelingError('Only POST, PUT and PATCH take a body or a form.');
  const db = getDb();
  if (!(await db.service.findFirst({ where: { id: serviceId, project_id: projectId }, select: { id: true } }))) throw new ModelingError('Service not found.');
  if (await db.endpoint.findFirst({ where: { service_id: serviceId, method, path }, select: { id: true } })) throw new ModelingError('This service has that method and path already.');

  const types = await db.dataType.findMany({ where: { project_id: projectId }, select: { id: true, name: true } });
  const idByName = new Map(types.map((row) => [row.name, row.id]));
  const resolve = (typeName: string | undefined): string | null => {
    if (!typeName) return null;
    const id = idByName.get(typeName);
    if (!id) throw new ModelingError(`No data type called ${typeName}.`);
    return id;
  };
  const now = new Date();
  const endpointId = randomUUID();
  const row = {
    id: endpointId, project_id: projectId, service_id: serviceId, name, method, path,
    description: input.description?.trim() || null,
    path_param_datatype_id: resolve(input.pathParam), query_param_datatype_id: resolve(input.queryParam),
    body_datatype_id: resolve(input.body), header_datatype_id: resolve(input.header), form_datatype_id: resolve(input.form),
    created_at: now, updated_at: now,
  };
  const responses = (input.responses ?? []).map((response) => ({
    id: randomUUID(), project_id: projectId, endpoint_id: endpointId, http_status_code: response.status,
    data_type_id: resolve(response.typeName)!, is_array: response.isArray, created_at: now, updated_at: now,
  }));
  return transact(async (tx) => {
    const created = await tx.endpoint.create({ data: row });
    if (responses.length > 0) await tx.endpointResponseAssociation.createMany({ data: responses });
    const saved = await tx.endpoint.findUniqueOrThrow({ where: { id: endpointId }, include: { endpoint_response_association: true } });
    recordVersion(tx, { projectId, entityType: 'ENDPOINT', entityId: endpointId, entityName: name, action: 'CREATED', state: buildEndpointView(saved) });
    return created;
  });
}

// The connections of the endpoint block its deletion, as in the SaaS reference check.
export async function findEndpointReferences(projectId: string, id: string): Promise<string[]> {
  const connections = await getDb().connection.findMany({ where: { project_id: projectId, OR: [{ from_id: id }, { to_id: id }] }, select: { id: true } });
  return connections.map((row) => `connection ${row.id}`);
}

export async function deleteEndpoint(projectId: string, id: string) {
  const db = getDb();
  const endpoint = await db.endpoint.findFirst({ where: { id, project_id: projectId }, include: { endpoint_response_association: true } });
  if (!endpoint) throw new ModelingError('Endpoint not found.');
  const references = await findEndpointReferences(projectId, id);
  if (references.length > 0) throw new ModelingError(`Still has ${references.join(', ')}.`);
  await transact(async (tx) => {
    recordVersion(tx, { projectId, entityType: 'ENDPOINT', entityId: id, entityName: endpoint.name, action: 'DELETED', state: null });
    await tx.endpoint.delete({ where: { id } });
  });
  return endpoint;
}

export const readEndpoint = (projectId: string, id: string) => getDb().endpoint.findFirst({ where: { id, project_id: projectId }, include: { service: true } });
