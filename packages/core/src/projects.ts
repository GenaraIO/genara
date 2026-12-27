import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ensureStateDir } from './config';
import { assertFolderFree, resolveProjectFolder } from './project-folder';
import { getDb, getHistoryDb } from './db';
import { listProjectFolders, readProjectFolder, saveProjectFolder } from './project-folder-db';
import { forgetProjectSlug, listSlugsStartingWith, saveProjectSlug } from './project-slugs';
import { architectures, type ArchitectureValue } from './modeling/enum-values';

export type NewProject = { name: string; slug?: string; description?: string; architecture?: ArchitectureValue; folder?: string };

// A URL name: lowercase letters and digits joined by single dashes, at most 60 characters; empty names become "project".
const NON_SLUG_RUN = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-+|-+$/g;

export function buildSlug(name: string): string {
  const slug = name.toLowerCase().replace(NON_SLUG_RUN, '-').replace(EDGE_DASHES, '').slice(0, 60).replace(EDGE_DASHES, '');
  return slug === '' ? 'project' : slug;
}

// The first free slug: the plain one, then -2, -3 and so on.
export async function pickFreeSlug(name: string): Promise<string> {
  const base = buildSlug(name);
  const taken = new Set(await listSlugsStartingWith(base));
  if (!taken.has(base)) return base;
  let counter = 2;
  while (taken.has(`${base}-${counter}`)) counter += 1;
  return `${base}-${counter}`;
}

/**
 * Creates a local project: the row, and the folder's pointer file. The folder holds only that, the model lives in the
 * SQLite file. Every caller (genara init, the web app) goes through here, so the rules of project-folder.ts hold for
 * all: a relative folder is relative to where the process stands, and a folder of another project is refused.
 */
export async function createProject(input: NewProject) {
  const folder = resolveProjectFolder(input.folder ?? input.name, process.cwd());
  assertFolderFree(folder);
  const now = new Date();
  const id = randomUUID();
  await writeFile(resolve(ensureStateDir(folder), 'project.json'), `${JSON.stringify({ projectId: id, backend: 'local' }, null, 2)}\n`);
  await saveProjectFolder(id, folder);
  const slug = input.slug ?? (await pickFreeSlug(input.name));
  await saveProjectSlug(id, slug);
  try {
    const project = await getDb().project.create({
      data: { id, name: input.name, description: input.description || null, ...(input.architecture ? { architecture: architectures.toMember(input.architecture) } : {}), created_at: now, updated_at: now },
    });
    return { ...project, slug, folder };
  } catch (error) {
    // The name stays free for the next try.
    await forgetProjectSlug(id);
    throw error;
  }
}

export async function listProjectRows() {
  const projects = await getDb().project.findMany({
    where: { deleted_at: null },
    orderBy: { created_at: 'desc' },
    include: { _count: { select: { service: true, endpoint: true, data_type: true, database_table: true, flow: true } } },
  });
  const folders = await listProjectFolders();
  return projects.map((project) => ({
    name: project.name,
    href: `/projects/${project.id}`,
    folder: folders.get(project.id),
    services: project._count.service,
    endpoints: project._count.endpoint,
    dataTypes: project._count.data_type,
    tables: project._count.database_table,
    flows: project._count.flow,
  }));
}

export async function readProjectSummary(projectId: string) {
  const project = await getDb().project.findFirst({
    where: { id: projectId, deleted_at: null },
    include: { _count: { select: { service: true, endpoint: true, data_type: true, database_table: true, flow: true } } },
  });
  if (!project) return null;
  return {
    name: project.name,
    description: project.description,
    folder: await readProjectFolder(project.id),
    services: project._count.service,
    endpoints: project._count.endpoint,
    dataTypes: project._count.data_type,
    tables: project._count.database_table,
    flows: project._count.flow,
    pages: [`/projects/${project.id}/services`, `/projects/${project.id}/endpoints`, `/projects/${project.id}/data-types`, `/projects/${project.id}/tables`, `/projects/${project.id}/flows`, `/projects/${project.id}/history`],
  };
}

export async function listServiceRows(projectId: string) {
  const rows = await getDb().service.findMany({ where: { project_id: projectId }, orderBy: { name: 'asc' } });
  return rows.map((row) => ({ name: row.name, description: row.description, baseUrl: row.base_url, delete: `/projects/${projectId}/services/${row.id}/delete` }));
}

export async function listEndpointRows(projectId: string) {
  const rows = await getDb().endpoint.findMany({ where: { project_id: projectId }, include: { service: true }, orderBy: [{ service_id: 'asc' }, { path: 'asc' }] });
  return rows.map((row) => ({ name: row.name, service: row.service.name, method: row.method, path: row.path, description: row.description, delete: `/projects/${projectId}/endpoints/${row.id}/delete` }));
}

export async function listDataTypeRows(projectId: string) {
  const rows = await getDb().dataType.findMany({ where: { project_id: projectId }, include: { field: { orderBy: { name: 'asc' } } }, orderBy: { name: 'asc' } });
  const names = new Map(rows.map((row) => [row.id, row.name]));
  return rows.map((row) => ({
    name: row.name,
    description: row.description,
    fields: row.field.map((field) => `${field.name}: ${names.get(field.data_type_id) ?? field.data_type_id}${field.is_array ? '[]' : ''}${field.is_required ? '!' : field.is_nullable ? '?' : ''}`).join(', '),
    delete: `/projects/${projectId}/data-types/${row.id}/delete`,
  }));
}

export async function listTableRows(projectId: string) {
  const rows = await getDb().databaseTable.findMany({ where: { project_id: projectId }, orderBy: { name: 'asc' } });
  return rows.map((row) => ({ name: row.name, description: row.description }));
}

export async function listFlowRows(projectId: string) {
  const rows = await getDb().flow.findMany({ where: { project_id: projectId }, orderBy: { name: 'asc' } });
  return rows.map((row) => ({ name: row.name, description: row.description }));
}

export async function listVersionRows(projectId: string) {
  const rows = await getHistoryDb().entityVersion.findMany({ where: { project_id: projectId }, orderBy: { created_at: 'desc' }, take: 100 });
  return rows.map((row) => ({ entity: row.entity_type, entityId: row.entity_id, version: row.version, at: row.created_at }));
}
