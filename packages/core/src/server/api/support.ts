import { createHash } from 'node:crypto';
import { z, type ZodType } from 'zod';
import { getDb } from '../../db';
import { findProjectIdBySlug, listProjectSlugs, readProjectSlug } from '../../project-slugs';
import { readConnectionGroups } from './graph-support';
import type { ApiRequest, ApiResponse } from './respond';

export type ReferenceGroup = { type: string; label: string; items: { id: string; label: string }[] };
export type CanDelete = { canDelete: boolean; planHash: string; references: ReferenceGroup[]; kept?: ReferenceGroup[] };

export const failure = (status: number, code: string, params?: Record<string, unknown>): ApiResponse => ({
  status,
  body: { statusCode: status, code, ...(params ? { params } : {}) },
});

const ENGLISH = z.locales.en();

/** Why a value failed, as a sentence: zod's own, or its default wording when the schema put a code in its place; a refinement's own params.reason. */
function describeIssue(issue: z.core.$ZodIssue): string | undefined {
  if (!issue.message.startsWith('ERR_')) return issue.message;
  if (issue.code === 'custom') return typeof issue.params?.reason === 'string' ? issue.params.reason : undefined;
  const text = ENGLISH.localeError(issue as never);
  return typeof text === 'string' ? text : text?.message;
}

/**
 * Field errors in the shape the forms read: one entry per failing path, the zod message is the code. The sentence of
 * what was wrong (expected type, allowed values, pattern) rides along as params.reason, for callers without a form.
 */
export function validateBody<T>(schema: ZodType<T>, body: unknown, code = 'ERR_VALIDATION'): { value: T } | { response: ApiResponse } {
  const result = schema.safeParse(body, { reportInput: true });
  if (result.success) return { value: result.data };
  // A module with its own code reports every message that is no code of its own as that code.
  const details = result.error.issues
    // An unknown key of the body itself has no path: the key is the field that was refused.
    .flatMap((issue) => (issue.code === 'unrecognized_keys' && issue.path.length === 0 ? issue.keys.map((key) => ({ ...issue, path: [key] })) : [issue]))
    .filter((issue) => issue.path.length > 0)
    .map((issue) => {
      const shown = code === 'ERR_VALIDATION' || issue.message.startsWith('ERR_') ? issue.message : code;
      const reason = describeIssue(issue);
      return { field: issue.path.join('.'), code: shown, ...(reason && reason !== shown ? { params: { reason } } : {}) };
    });
  return { response: { status: 400, body: { statusCode: 400, code, details } } };
}

/** What a project is read with: its tags. */
export const includeTags = { project_tag: { select: { tag: true }, orderBy: { tag: 'asc' } } } as const;

/**
 * A path segment names a project by slug or id, or by its name when only one project has it, case ignored: as
 * `genara model --project` takes it. Live projects, or those in the trash.
 */
export async function findProjectByKey(key: string, deleted = false) {
  const live = deleted ? { not: null } : null;
  const bySlug = await findProjectIdBySlug(key);
  const exact = await getDb().project.findFirst({ where: { id: { in: bySlug ? [bySlug, key] : [key] }, deleted_at: live }, include: includeTags });
  if (exact) return { ...exact, slug: await readProjectSlug(exact.id) };
  const wanted = key.toLowerCase();
  const slugs = await listProjectSlugs();
  const named = (await getDb().project.findMany({ where: { deleted_at: live }, include: includeTags }))
    .map((row) => ({ ...row, slug: slugs.get(row.id) ?? row.id }))
    .filter((row) => row.slug.toLowerCase() === wanted || row.name.toLowerCase() === wanted);
  return named.length === 1 ? named[0]! : null;
}

export const findLiveProject = (key: string) => findProjectByKey(key);

export type ProjectRow = NonNullable<Awaited<ReturnType<typeof findLiveProject>>>;

/** The fingerprint a cascade delete carries back, so it only runs on the list the user saw. */
export function buildPlanHash(references: ReferenceGroup[]): string {
  const lines = references.flatMap((group) => group.items.map((item) => `${group.type}:${item.id}`)).sort();
  return createHash('sha256').update(lines.join('\n')).digest('hex');
}

export function buildCanDelete(groups: ReferenceGroup[], kept: ReferenceGroup[] = []): CanDelete {
  const references = groups.filter((group) => group.items.length > 0);
  const keptGroups = kept.filter((group) => group.items.length > 0);
  return { canDelete: references.length === 0, planHash: buildPlanHash(references), references, ...(keptGroups.length > 0 ? { kept: keptGroups } : {}) };
}

/** Null when the cascade may run: it needs the plan of the check the caller saw. */
export function checkDeletePlan(check: CanDelete, plan: string | null): ApiResponse | null {
  if (plan === null) return failure(400, 'ERR_DELETE_PLAN_REQUIRED');
  if (plan !== check.planHash) return failure(409, 'ERR_DELETE_PLAN_CHANGED', { references: check.references, planHash: check.planHash });
  return null;
}

export const buildBlocked = (code: string, check: CanDelete): ApiResponse => failure(409, code, { references: check.references, planHash: check.planHash });

export const isCascade = (request: ApiRequest): boolean => request.query.get('cascade') === 'true';

/** The connections on one of the elements, and the flows that draw them: what deleting the elements takes along. */
export const findConnectionGroups = (projectId: string, ids: string[]): Promise<ReferenceGroup[]> => readConnectionGroups(getDb(), projectId, ids);

// The first of "<base>-copy", "<base>-copy-2", ... not taken, the base cut so the whole fits the limit.
export function pickCopyName(base: string, taken: ReadonlySet<string>, max: number): string {
  const build = (attempt: number): string => {
    const suffix = attempt === 1 ? '-copy' : `-copy-${attempt}`;
    return `${base.slice(0, max - suffix.length)}${suffix}`;
  };
  let attempt = 1;
  while (taken.has(build(attempt))) attempt += 1;
  return build(attempt);
}

/** The check of an element only connections hold: its connections, and the flows that draw them. */
export async function readConnectedCanDelete(projectId: string, id: string): Promise<CanDelete> {
  return buildCanDelete(await findConnectionGroups(projectId, [id]));
}

/** Null when the delete may go on: nothing connects the element, or a cascade carries the plan of the check; the caller then cuts its connections. */
export function refuseConnectedDelete(request: ApiRequest, check: CanDelete, blockedCode: string): ApiResponse | null {
  if (check.canDelete) return null;
  if (!isCascade(request)) return buildBlocked(blockedCode, check);
  return checkDeletePlan(check, request.query.get('plan'));
}
