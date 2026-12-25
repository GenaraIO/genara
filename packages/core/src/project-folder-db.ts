import { getLocalDb } from './db';

// Where the folder of a project is, is no part of its model: local-db knows it, project-db does not.

export async function saveProjectFolder(projectId: string, path: string): Promise<void> {
  await getLocalDb().projectFolder.upsert({ where: { project_id: projectId }, update: { path }, create: { project_id: projectId, path } });
}

export async function readProjectFolder(projectId: string): Promise<string> {
  const row = await getLocalDb().projectFolder.findUnique({ where: { project_id: projectId } });
  if (!row) throw new Error(`local-db knows no folder of project ${projectId}`);
  return row.path;
}

/** The folder of every project by its id. */
export async function listProjectFolders(): Promise<Map<string, string>> {
  return new Map((await getLocalDb().projectFolder.findMany()).map((row) => [row.project_id, row.path]));
}

export async function forgetProjectFolder(projectId: string): Promise<void> {
  await getLocalDb().projectFolder.deleteMany({ where: { project_id: projectId } });
}
