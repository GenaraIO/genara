import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getDb } from '../../db';
import { recordVersion, transact } from '../../history';
import { buildEnvironmentVariableSnapshot, buildEnvironmentVariableView } from '../../modeling/views';
import { toVariableKindMember } from '../../modeling/enum-values';
import { keepsValue, mergeServiceIds, resolveStoredKind, type VariableKind } from '../../modeling/variables';
import type { Prisma } from '../../../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { envFileNameSchema, envKeySchema, envKindSchema, envValueSchema } from '../../schemas/environment-variable';
import { created, notFound, ok, refused, type ApiRequest, type ApiResponse } from './respond';
import { failure, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_ENV_VAR_NOT_FOUND';
const KEY_EXISTS = 'ERR_ENV_VAR_KEY_EXISTS';
const SECRET_HAS_VALUE = 'ERR_ENV_VAR_SECRET_HAS_VALUE';
const FILE_NAME_REQUIRED = 'ERR_ENV_VAR_FILE_NAME_REQUIRED';
const FILE_NAME_INVALID = 'ERR_ENV_VAR_FILE_NAME_INVALID';
const IMPORT_MAX = 500;

type Tx = Prisma.TransactionClient;

const include = { variable_service_association: true } as const;

const serviceIdSchema = z.string().min(1, 'ERR_SERVICE_NOT_FOUND').max(100, 'ERR_SERVICE_NOT_FOUND');

type ValueFields = { kind?: VariableKind | undefined; value?: string | null | undefined; overrides?: Record<string, string> | undefined; fileName?: string | undefined };

// A secret or a file carries no value; a file needs its name and no other kind has one.
function addVariableIssues(variable: ValueFields, ctx: z.RefinementCtx, path: (string | number)[] = []): void {
  const noValue = variable.kind === 'secret' || variable.kind === 'file';
  if (noValue && variable.value !== undefined && variable.value !== null) ctx.addIssue({ code: 'custom', message: SECRET_HAS_VALUE, path: [...path, 'value'] });
  if (noValue && Object.keys(variable.overrides ?? {}).length > 0) ctx.addIssue({ code: 'custom', message: SECRET_HAS_VALUE, path: [...path, 'overrides'] });
  if (variable.kind === 'file' && variable.fileName === undefined) ctx.addIssue({ code: 'custom', message: FILE_NAME_REQUIRED, path: [...path, 'fileName'] });
  if (variable.kind !== undefined && variable.kind !== 'file' && variable.fileName !== undefined) ctx.addIssue({ code: 'custom', message: FILE_NAME_INVALID, path: [...path, 'fileName'] });
}

const createVariableSchema = z
  .object({
    key: envKeySchema,
    value: envValueSchema.nullable().default(null),
    kind: envKindSchema.default('plaintext'),
    fileName: envFileNameSchema.optional(),
    masked: z.boolean().default(false),
    appliesToFutureServices: z.boolean().default(true),
    serviceIds: z.array(serviceIdSchema).max(200).default([]),
    overrides: z.record(serviceIdSchema, envValueSchema).default({}),
  })
  .strict()
  .superRefine((variable, ctx) => addVariableIssues(variable, ctx));

const updateVariableSchema = z
  .object({
    key: envKeySchema.optional(),
    value: envValueSchema.nullable().optional(),
    kind: envKindSchema.optional(),
    fileName: envFileNameSchema.optional(),
    masked: z.boolean().optional(),
    appliesToFutureServices: z.boolean().optional(),
    serviceIds: z.array(serviceIdSchema).max(200).optional(),
    overrides: z.record(serviceIdSchema, envValueSchema).optional(),
  })
  .strict()
  .superRefine((variable, ctx) => addVariableIssues(variable, ctx));

const importVariablesSchema = z
  .object({ variables: z.array(createVariableSchema).min(1, 'ERR_VALIDATION').max(IMPORT_MAX, 'ERR_ENV_VAR_IMPORT_TOO_LARGE') })
  .strict()
  .superRefine((body, ctx) => {
    const seen = new Set<string>();
    for (const [index, variable] of body.variables.entries()) {
      if (seen.has(variable.key)) ctx.addIssue({ code: 'custom', message: KEY_EXISTS, path: ['variables', index, 'key'] });
      seen.add(variable.key);
    }
  });

const findVariable = (projectId: string, id: string) => getDb().environmentVariables.findFirst({ where: { id, project_id: projectId }, include });

// Null when every service belongs to the project.
async function findServiceProblem(projectId: string, serviceIds: string[]): Promise<ApiResponse | null> {
  const wanted = [...new Set(serviceIds)];
  if (wanted.length === 0) return null;
  const found = await getDb().service.count({ where: { project_id: projectId, id: { in: wanted } } });
  return found === wanted.length ? null : notFound('ERR_SERVICE_NOT_FOUND');
}

const buildLinks = (projectId: string, variableId: string, serviceIds: string[], overrides: Record<string, string>, keepsOwnValues: boolean, now: Date) =>
  serviceIds.map((serviceId) => ({
    id: randomUUID(), project_id: projectId, service_id: serviceId, variable_id: variableId,
    override_value: keepsOwnValues ? (overrides[serviceId] ?? null) : null, created_at: now, updated_at: now,
  }));

async function readSaved(tx: Tx, id: string) {
  return tx.environmentVariables.findUniqueOrThrow({ where: { id }, include });
}

async function listVariables(project: ProjectRow): Promise<ApiResponse> {
  const rows = await getDb().environmentVariables.findMany({ where: { project_id: project.id }, include, orderBy: { created_at: 'asc' } });
  return ok(rows.map(buildEnvironmentVariableView));
}

async function createVariable(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(createVariableSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const db = getDb();
  if (await db.environmentVariables.findFirst({ where: { project_id: project.id, key: input.key }, select: { id: true } })) return failure(409, KEY_EXISTS);
  const problem = await findServiceProblem(project.id, mergeServiceIds(input.serviceIds, input.overrides));
  if (problem) return problem;
  const stored = resolveStoredKind(input)!;
  const keeps = keepsValue(stored);
  const now = new Date();
  const row = await transact(async (tx) => {
    const id = randomUUID();
    await tx.environmentVariables.create({
      data: {
        id, project_id: project.id, key: input.key, value: keeps ? input.value : null, kind: toVariableKindMember(stored.kind), masked: stored.masked, file_name: stored.fileName,
        applies_to_future_services: input.appliesToFutureServices, created_at: now, updated_at: now,
      },
    });
    await tx.variableServiceAssociation.createMany({ data: buildLinks(project.id, id, mergeServiceIds(input.serviceIds, input.overrides), input.overrides, keeps, now) });
    const saved = await readSaved(tx, id);
    recordVersion(tx, { projectId: project.id, entityType: 'ENVIRONMENT_VARIABLE', entityId: id, entityName: input.key, action: 'CREATED', state: buildEnvironmentVariableSnapshot(saved) });
    return saved;
  });
  return created(buildEnvironmentVariableView(row));
}

async function updateVariable(project: ProjectRow, id: string, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(updateVariableSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const input = parsed.value;
  const db = getDb();
  const row = await findVariable(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  const current = buildEnvironmentVariableView(row);
  if (input.key !== undefined && (await db.environmentVariables.findFirst({ where: { project_id: project.id, key: input.key, id: { not: id } }, select: { id: true } }))) return failure(409, KEY_EXISTS);

  const stored = resolveStoredKind(input, { kind: current.kind, masked: current.masked, fileName: row.file_name });
  const kind = stored?.kind ?? current.kind;
  const masked = stored?.masked ?? current.masked;
  const wasNoValue = current.kind === 'secret' || current.kind === 'file';
  const isNoValue = kind === 'secret' || kind === 'file';
  const becomesNoValue = isNoValue && !wasNoValue;
  // The body only shows the request: a file without a name, a name on another kind and a value on a stored secret are caught against the stored row.
  if (kind === 'file' && !stored?.fileName && !row.file_name) return refused('fileName', FILE_NAME_REQUIRED);
  if (input.fileName !== undefined && kind !== 'file') return refused('fileName', FILE_NAME_INVALID);
  if (isNoValue && !becomesNoValue && input.value !== undefined && input.value !== null) return refused('value', SECRET_HAS_VALUE);
  if (isNoValue && !becomesNoValue && Object.keys(input.overrides ?? {}).length > 0) return refused('overrides', SECRET_HAS_VALUE);

  const keeps = keepsValue({ kind, masked });
  // Own values stay when not sent (narrowed to the new services); sent ones replace all; a secret loses every one.
  const overrides = becomesNoValue ? {} : (input.overrides ?? current.overrides);
  const dropsOwnValues = !keeps && Object.keys(current.overrides).length > 0;
  const touchesLinks = input.serviceIds !== undefined || input.overrides !== undefined || becomesNoValue || dropsOwnValues;
  const serviceIds = touchesLinks ? mergeServiceIds(input.serviceIds ?? current.serviceIds, becomesNoValue ? {} : (input.overrides ?? {})) : undefined;
  if (serviceIds !== undefined) {
    const problem = await findServiceProblem(project.id, serviceIds);
    if (problem) return problem;
  }
  const now = new Date();
  const saved = await transact(async (tx) => {
    if (serviceIds !== undefined) {
      await tx.variableServiceAssociation.deleteMany({ where: { variable_id: id } });
      await tx.variableServiceAssociation.createMany({ data: buildLinks(project.id, id, serviceIds, overrides, keeps, now) });
    }
    await tx.environmentVariables.update({
      where: { id },
      data: {
        ...(input.key !== undefined ? { key: input.key } : {}),
        // A masked variable, a secret and a file keep no value; only a plain one takes what was sent.
        ...(!keeps ? { value: null } : input.value !== undefined ? { value: input.value } : {}),
        ...(stored ? { kind: toVariableKindMember(stored.kind), masked: stored.masked, file_name: stored.fileName } : {}),
        ...(input.appliesToFutureServices !== undefined ? { applies_to_future_services: input.appliesToFutureServices } : {}),
        updated_at: now,
      },
    });
    const next = await readSaved(tx, id);
    recordVersion(tx, { projectId: project.id, entityType: 'ENVIRONMENT_VARIABLE', entityId: id, entityName: next.key, action: 'UPDATED', state: buildEnvironmentVariableSnapshot(next) });
    return next;
  });
  return ok(buildEnvironmentVariableView(saved));
}

async function deleteVariable(project: ProjectRow, id: string): Promise<ApiResponse> {
  const row = await findVariable(project.id, id);
  if (!row) return notFound(NOT_FOUND);
  await transact(async (tx) => {
    recordVersion(tx, { projectId: project.id, entityType: 'ENVIRONMENT_VARIABLE', entityId: id, entityName: row.key, action: 'DELETED', state: null });
    await tx.variableServiceAssociation.deleteMany({ where: { variable_id: id } });
    await tx.environmentVariables.delete({ where: { id } });
  });
  return ok({ success: true });
}

// Upsert by key: each entry is the final state of its variable, so it replaces the services and own values stored.
async function importVariables(project: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(importVariablesSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const entries = parsed.value.variables;
  const problem = await findServiceProblem(project.id, entries.flatMap((entry) => mergeServiceIds(entry.serviceIds, entry.overrides)));
  if (problem) return problem;
  const now = new Date();
  const results = await transact(async (tx) => {
    const outcomes: { id: string; isNew: boolean }[] = [];
    for (const entry of entries) {
      const stored = resolveStoredKind(entry)!;
      const keeps = keepsValue(stored);
      const existing = await tx.environmentVariables.findFirst({ where: { project_id: project.id, key: entry.key }, select: { id: true } });
      const id = existing?.id ?? randomUUID();
      const columns = { value: keeps ? entry.value : null, kind: toVariableKindMember(stored.kind), masked: stored.masked, file_name: stored.fileName, applies_to_future_services: entry.appliesToFutureServices, updated_at: now };
      if (existing) {
        await tx.variableServiceAssociation.deleteMany({ where: { variable_id: id } });
        await tx.environmentVariables.update({ where: { id }, data: columns });
      } else {
        await tx.environmentVariables.create({ data: { id, project_id: project.id, key: entry.key, created_at: now, ...columns } });
      }
      await tx.variableServiceAssociation.createMany({ data: buildLinks(project.id, id, mergeServiceIds(entry.serviceIds, entry.overrides), entry.overrides, keeps, now) });
      const saved = await readSaved(tx, id);
      recordVersion(tx, { projectId: project.id, entityType: 'ENVIRONMENT_VARIABLE', entityId: id, entityName: entry.key, action: existing ? 'UPDATED' : 'CREATED', state: buildEnvironmentVariableSnapshot(saved) });
      outcomes.push({ id, isNew: !existing });
    }
    const rows = await tx.environmentVariables.findMany({ where: { id: { in: outcomes.map((outcome) => outcome.id) } }, include });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return { outcomes, variables: outcomes.map((outcome) => buildEnvironmentVariableView(byId.get(outcome.id)!)) };
  });
  return ok({ created: results.outcomes.filter((outcome) => outcome.isNew).length, updated: results.outcomes.filter((outcome) => !outcome.isNew).length, variables: results.variables });
}

/** Answers project/<key>/variables/...: keys, kinds and the services that carry them; a value is kept only for a plain, unmasked variable. */
export async function handleEnvironmentVariables(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [id, nested] = request.segments;
  const { method } = request;
  if (!id) {
    if (method === 'GET') return listVariables(project);
    return method === 'POST' ? createVariable(project, request) : null;
  }
  if (id === 'import') return method === 'POST' && !nested ? importVariables(project, request) : null;
  if (!nested) {
    if (method === 'GET') {
      const row = await findVariable(project.id, id);
      return row ? ok(buildEnvironmentVariableView(row)) : notFound(NOT_FOUND);
    }
    if (method === 'PATCH' || method === 'PUT') return updateVariable(project, id, request);
    return method === 'DELETE' ? deleteVariable(project, id) : null;
  }
  return null;
}
