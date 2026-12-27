import { getLocalDb } from './db';

// The short name of a project is given on this computer: local-db knows it, project-db does not.

export async function saveProjectSlug(projectId: string, slug: string): Promise<void> {
  await getLocalDb().projectSlug.upsert({ where: { project_id: projectId }, update: { slug }, create: { project_id: projectId, slug } });
}

/** The short name of a project; one without a row goes by its id. */
export async function readProjectSlug(projectId: string): Promise<string> {
  return (await getLocalDb().projectSlug.findUnique({ where: { project_id: projectId } }))?.slug ?? projectId;
}

/** The short name of every project by its id. */
export async function listProjectSlugs(): Promise<Map<string, string>> {
  return new Map((await getLocalDb().projectSlug.findMany()).map((row) => [row.project_id, row.slug]));
}

/** The project that goes by the short name, or null. */
export async function findProjectIdBySlug(slug: string): Promise<string | null> {
  return (await getLocalDb().projectSlug.findUnique({ where: { slug } }))?.project_id ?? null;
}

export async function listSlugsStartingWith(base: string): Promise<string[]> {
  return (await getLocalDb().projectSlug.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map((row) => row.slug);
}

export async function forgetProjectSlug(projectId: string): Promise<void> {
  await getLocalDb().projectSlug.deleteMany({ where: { project_id: projectId } });
}
