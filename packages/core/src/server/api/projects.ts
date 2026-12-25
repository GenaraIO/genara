import { getDb } from '../../db';
import { buildSlug, createProject, pickFreeSlug } from '../../projects';
import { forgetProjectFolder, listProjectFolders, readProjectFolder } from '../../project-folder-db';
import { pickFreeFolder, ProjectFolderError, projectsRoot, resolveProjectFolder } from '../../project-folder';
import { matchPin } from '../../plugins/pins';
import { PREDEFINED_TYPES } from '../../modeling/predefined';
import { PROJECT_DESCRIPTION_MAX, projectTagsSchema } from '../../schemas/project';
import { readTextList } from '../../utils/text-list';
import { conflict, created, notFound, ok, readString, refused, type ApiRequest, type ApiResponse } from './respond';
import { findProjectByKey as findProject, validateBody } from './support';

const NOT_FOUND = 'ERR_PROJECT_NOT_FOUND';

// A description the specification cannot hold is refused here, not later by the render.
const isTooLong = (description: unknown): boolean => typeof description === 'string' && description.trim().length > PROJECT_DESCRIPTION_MAX;
const DESCRIPTION_TOO_LONG = refused('description', 'ERR_PROJECT_DESCRIPTION_TOO_LONG');
const TRASH_DAYS = 21;
const DAY_MS = 24 * 60 * 60 * 1000;

type ProjectRow = { id: string; name: string; slug: string; description: string | null; architecture: string; tags: unknown; created_at: Date; updated_at: Date; deleted_at: Date | null };

const buildProjectResponse = (row: ProjectRow, folder: string | undefined) => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  description: row.description ?? undefined,
  architecture: row.architecture,
  folder,
  tags: readTextList(row.tags),
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});


/** A refused folder as the API answers it: the field and the code, 400 for a path, 409 for a folder in use. */
const folderRefusal = (error: ProjectFolderError): ApiResponse =>
  error.apiCode === 'ERR_PROJECT_FOLDER_IN_USE' ? conflict('folder', error.apiCode) : refused('folder', error.apiCode);

type ListedProject = Awaited<ReturnType<typeof readListedProjects>>[number];

const readListedProjects = () =>
  getDb().project.findMany({
    where: { deleted_at: null },
    orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
    include: { _count: { select: { service: true, endpoint: true } }, plugin_installation: { where: { enabled: true }, select: { plugin_id: true } } },
  });

const byName = (a: ListedProject, b: ListedProject) => a.name.localeCompare(b.name);

// The orders of the platform's list; any other value keeps the newest first.
const SORTS: Record<string, (a: ListedProject, b: ListedProject) => number> = {
  updated: (a, b) => b.updated_at.getTime() - a.updated_at.getTime(),
  name: byName,
  created: (a, b) => b.created_at.getTime() - a.created_at.getTime(),
  services: (a, b) => b._count.service - a._count.service || byName(a, b),
  endpoints: (a, b) => b._count.endpoint - a._count.endpoint || byName(a, b),
};

const pluginIdsOf = (rows: ListedProject[]): string[] => [...new Set(rows.flatMap((row) => row.plugin_installation.map((plugin) => plugin.plugin_id)))].sort();

const tagsOf = (rows: ListedProject[]): string[] => [...new Set(rows.flatMap((row) => readTextList(row.tags)))].sort();

const readNames = (request: ApiRequest, key: string): string[] => (request.query.get(key) ?? '').split(',').filter(Boolean);

// Search, plugins and tags (any of them) and sort work over every project, then the page is cut; the facets name what there is to filter by.
async function listProjects(request: ApiRequest): Promise<ApiResponse> {
  const page = Math.max(1, Number(request.query.get('page') ?? 1));
  const limit = Math.min(200, Math.max(1, Number(request.query.get('limit') ?? 20)));
  const search = (request.query.get('search') ?? '').trim().toLowerCase();
  const plugins = readNames(request, 'plugins');
  const tags = readNames(request, 'tags');
  const all = await readListedProjects();
  const rows = all.filter(
    (row) =>
      row.name.toLowerCase().includes(search) &&
      (plugins.length === 0 || row.plugin_installation.some((plugin) => matchPin(plugin.plugin_id, plugins) !== undefined)) &&
      (tags.length === 0 || readTextList(row.tags).some((tag) => tags.includes(tag))),
  );
  const order = SORTS[request.query.get('sort') ?? ''];
  if (order) rows.sort(order);
  const folders = await listProjectFolders();
  const data = rows.slice((page - 1) * limit, page * limit).map((row) => ({ ...buildProjectResponse(row, folders.get(row.id)), serviceCount: row._count.service, endpointCount: row._count.endpoint, pluginIds: pluginIdsOf([row]) }));
  return ok({ data, facets: { tags: tagsOf(all), pluginIds: pluginIdsOf(all) }, total: rows.length, page, limit });
}

async function createProjectFromRequest(request: ApiRequest): Promise<ApiResponse> {
  const name = readString(request.body.name).trim();
  if (name === '') return refused('name', 'ERR_PROJECT_NAME_REQUIRED');
  if (isTooLong(request.body.description)) return DESCRIPTION_TOO_LONG;
  const wanted = readString(request.body.slug).trim();
  const slug = wanted === '' ? await pickFreeSlug(name) : buildSlug(wanted);
  if (await getDb().project.findFirst({ where: { slug }, select: { id: true } })) return conflict('slug', 'ERR_ALREADY_IN_USE');
  // The rules for the folder are the command line's too (project-folder.ts); only the default place is this app's.
  const asked = readString(request.body.folder).trim();
  try {
    const row = await createProject({
      name,
      slug,
      description: readString(request.body.description),
      architecture: readString(request.body.architecture) || undefined,
      folder: asked === '' ? pickFreeFolder(slug) : resolveProjectFolder(asked),
    });
    return created(buildProjectResponse(row, row.folder));
  } catch (error) {
    if (error instanceof ProjectFolderError) return folderRefusal(error);
    throw error;
  }
}

async function updateProject(row: ProjectRow, body: ApiRequest['body']): Promise<ApiResponse> {
  if (isTooLong(body.description)) return DESCRIPTION_TOO_LONG;
  const tags = body.tags === undefined ? undefined : validateBody(projectTagsSchema, { tags: body.tags });
  if (tags && 'response' in tags) return tags.response;
  const slug = readString(body.slug).trim();
  if (slug !== '' && slug !== row.slug) {
    if (buildSlug(slug) !== slug) return refused('slug', 'ERR_SLUG_INVALID');
    if (await getDb().project.findFirst({ where: { slug, id: { not: row.id } }, select: { id: true } })) return conflict('slug', 'ERR_ALREADY_IN_USE');
  }
  const updated = await getDb().project.update({
    where: { id: row.id },
    data: {
      ...(slug !== '' ? { slug } : {}),
      ...(typeof body.name === 'string' && body.name.trim() !== '' ? { name: body.name.trim() } : {}),
      ...(typeof body.description === 'string' ? { description: body.description } : {}),
      ...(tags ? { tags: [...new Set(tags.value.tags)] } : {}),
      updated_at: new Date(),
    },
  });
  return ok(buildProjectResponse(updated, await readProjectFolder(row.id)));
}

async function listTrash(): Promise<ApiResponse> {
  const rows = await getDb().project.findMany({ where: { deleted_at: { not: null } }, orderBy: { deleted_at: 'desc' } });
  return ok(
    rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      description: row.description ?? null,
      architecture: row.architecture,
      deletedAt: row.deleted_at!.toISOString(),
      purgeAt: new Date(row.deleted_at!.getTime() + TRASH_DAYS * DAY_MS).toISOString(),
    })),
  );
}

// The slug of a trashed project is freed so a new project may take the name; restoring picks a free one again.
async function trashProject(row: ProjectRow): Promise<ApiResponse> {
  await getDb().project.update({ where: { id: row.id }, data: { deleted_at: new Date(), slug: `${row.slug}~${row.id}`, updated_at: new Date() } });
  return ok({ success: true, message: 'Project deleted successfully' });
}

async function restoreProject(key: string): Promise<ApiResponse> {
  const row = await getDb().project.findFirst({ where: { id: key, deleted_at: { not: null } } });
  if (!row) return notFound(NOT_FOUND);
  const slug = await pickFreeSlug(row.slug.split('~')[0] ?? row.name);
  const restored = await getDb().project.update({ where: { id: row.id }, data: { deleted_at: null, slug, updated_at: new Date() } });
  return ok(buildProjectResponse(restored, await readProjectFolder(row.id)));
}

async function purgeProject(key: string): Promise<ApiResponse> {
  const row = await getDb().project.findFirst({ where: { id: key, deleted_at: { not: null } }, select: { id: true } });
  if (!row) return notFound(NOT_FOUND);
  await getDb().project.delete({ where: { id: row.id } });
  await forgetProjectFolder(row.id);
  return ok();
}

/** Answers what the project service of the SaaS answers at its root; null when the path belongs to a module not ported yet. */
export async function handleProjectRoot(request: ApiRequest): Promise<ApiResponse | null> {
  const [key, area] = request.segments;
  const { method } = request;
  if (!key) {
    if (method === 'GET') return listProjects(request);
    if (method === 'POST') return createProjectFromRequest(request);
    return null;
  }
  if (key === 'predefined-data-types' && method === 'GET') {
    return ok(PREDEFINED_TYPES.map((name, index) => ({ name, label: name[0] + name.slice(1).toLowerCase(), description: null, sortOrder: index })));
  }
  if (key === 'by-slug' && method === 'GET') {
    const row = area ? await findProject(area) : null;
    return row ? ok({ projectId: row.id, slug: row.slug }) : notFound(NOT_FOUND);
  }
  if (key === 'trash' && method === 'GET') return listTrash();
  // Where a new project goes unless the person names a folder: the create dialog shows <root>/<slug>.
  if (key === 'defaults' && method === 'GET') return ok({ folderRoot: projectsRoot() });
  if (!area) {
    const row = await findProject(key);
    if (!row) return notFound(NOT_FOUND);
    if (method === 'GET') return ok(buildProjectResponse(row, await readProjectFolder(row.id)));
    if (method === 'PATCH') return updateProject(row, request.body);
    if (method === 'DELETE') return trashProject(row);
    return null;
  }
  if (area === 'slug' && method === 'PUT') {
    const row = await findProject(key);
    return row ? updateProject(row, request.body) : notFound(NOT_FOUND);
  }
  if (area === 'purge' && method === 'DELETE') return purgeProject(key);
  if (area === 'restore' && method === 'POST') return restoreProject(key);
  return null;
}
