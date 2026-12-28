import { getDb } from '../../db';
import { architectures } from '../../modeling/enum-values';
import { buildSlug, createProject, pickFreeSlug } from '../../projects';
import { findProjectIdBySlug, forgetProjectSlug, listProjectSlugs, readProjectSlug, saveProjectSlug } from '../../project-slugs';
import { forgetProjectFolder, listProjectFolders, readProjectFolder } from '../../project-folder-db';
import { pickFreeFolder, ProjectFolderError, projectsRoot, resolveProjectFolder } from '../../project-folder';
import { matchPin } from '../../plugins/pins';
import { PREDEFINED_TYPES } from '../../modeling/predefined';
import { PROJECT_DESCRIPTION_MAX, projectPatchSchema, projectTagsSchema } from '../../schemas/project';
import { conflict, created, notFound, ok, readString, refused, type ApiRequest, type ApiResponse } from './respond';
import { copyProject, duplicateBodySchema } from './duplicate-project';
import { readGraphAnswer } from './project-graph';
import { failure, findProjectByKey as findProject, includeTags, validateBody, type ProjectRow } from './support';

const NOT_FOUND = 'ERR_PROJECT_NOT_FOUND';

// A description the specification cannot hold is refused here, not later by the render.
const isTooLong = (description: unknown): boolean => typeof description === 'string' && description.trim().length > PROJECT_DESCRIPTION_MAX;
const DESCRIPTION_TOO_LONG = refused('description', 'ERR_PROJECT_DESCRIPTION_TOO_LONG');
const TRASH_DAYS = 21;
// The predefined types come with the program, not from a table: they carry the day the platform introduced them.
const PREDEFINED_SINCE = '2026-07-03T00:00:00.000Z';
const DAY_MS = 24 * 60 * 60 * 1000;

// Without the slug: it lives in local-db and is asked for at project-local, so the project service stays the one the platform imports.
export const buildProjectResponse = (row: Omit<ProjectRow, 'deleted_at' | 'slug'>, folder: string | undefined) => ({
  id: row.id,
  name: row.name,
  description: row.description ?? undefined,
  architecture: architectures.toValue(row.architecture),
  folder,
  tags: row.project_tag.map((entry) => entry.tag),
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
    include: { ...includeTags, _count: { select: { service: true, endpoint: true } }, plugin_installation: { select: { plugin_id: true } } },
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

const tagsOf = (rows: ListedProject[]): string[] => [...new Set(rows.flatMap((row) => row.project_tag.map((entry) => entry.tag)))].sort();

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
      (tags.length === 0 || row.project_tag.some((entry) => tags.includes(entry.tag))),
  );
  const order = SORTS[request.query.get('sort') ?? ''];
  if (order) rows.sort(order);
  const folders = await listProjectFolders();
  const data = rows.slice((page - 1) * limit, page * limit).map((row) => ({ ...buildProjectResponse(row, folders.get(row.id)), serviceCount: row._count.service, endpointCount: row._count.endpoint, pluginIds: pluginIdsOf([row]) }));
  return ok({ data, facets: { tags: tagsOf(all), pluginIds: pluginIdsOf(all) }, total: rows.length, page, limit });
}

async function createProjectFromRequest(request: ApiRequest): Promise<ApiResponse> {
  if (request.body.slug !== undefined) return refused('slug', 'ERR_VALIDATION');
  const name = readString(request.body.name).trim();
  if (name === '') return refused('name', 'ERR_PROJECT_NAME_REQUIRED');
  if (isTooLong(request.body.description)) return DESCRIPTION_TOO_LONG;
  const asksArchitecture = readString(request.body.architecture);
  const architecture = architectures.findMember(asksArchitecture);
  if (asksArchitecture !== '' && !architecture) return refused('architecture', 'ERR_PROJECT_ARCHITECTURE_INVALID');
  const slug = await pickFreeSlug(name);
  // The rules for the folder are the command line's too (project-folder.ts); only the default place is this app's.
  const asked = readString(request.body.folder).trim();
  try {
    const row = await createProject({
      name,
      slug,
      description: readString(request.body.description),
      architecture: architecture ? architectures.toValue(architecture) : undefined,
      folder: asked === '' ? pickFreeFolder(slug) : resolveProjectFolder(asked),
    });
    return created(buildProjectResponse({ ...row, project_tag: [] }, row.folder));
  } catch (error) {
    if (error instanceof ProjectFolderError) return folderRefusal(error);
    throw error;
  }
}

async function updateProject(row: ProjectRow, body: ApiRequest['body']): Promise<ApiResponse> {
  if (isTooLong(body.description)) return DESCRIPTION_TOO_LONG;
  const tags = body.tags === undefined ? undefined : validateBody(projectTagsSchema, { tags: body.tags });
  if (tags && 'response' in tags) return tags.response;
  const updated = await getDb().project.update({
    where: { id: row.id },
    data: {
      ...(typeof body.name === 'string' && body.name.trim() !== '' ? { name: body.name.trim() } : {}),
      ...(typeof body.description === 'string' ? { description: body.description } : {}),
      ...(tags ? { project_tag: { deleteMany: {}, create: [...new Set(tags.value.tags)].map((tag) => ({ tag })) } } : {}),
      updated_at: new Date(),
    },
    include: includeTags,
  });
  return ok(buildProjectResponse(updated, await readProjectFolder(row.id)));
}

/** The slug a project in the trash had: it is stored as `<slug>~<id>`, and no slug holds a ~. */
const readFormerSlug = (stored: string): string => stored.split('~')[0]!;

async function listTrash(): Promise<ApiResponse> {
  const rows = await getDb().project.findMany({ where: { deleted_at: { not: null } }, orderBy: { deleted_at: 'desc' } });
  return ok(
    rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description ?? null,
      architecture: architectures.toValue(row.architecture),
      deletedAt: row.deleted_at!.toISOString(),
      purgeAt: new Date(row.deleted_at!.getTime() + TRASH_DAYS * DAY_MS).toISOString(),
    })),
  );
}

// The slug of a trashed project is freed so a new project may take the name; restoring picks a free one again.
async function trashProject(row: ProjectRow): Promise<ApiResponse> {
  await getDb().project.update({ where: { id: row.id }, data: { deleted_at: new Date(), updated_at: new Date() } });
  await saveProjectSlug(row.id, `${row.slug}~${row.id}`);
  return ok({ success: true, message: 'Project deleted successfully' });
}

/** The project in the trash, or the refusal: 404 for none, 400 for one that is not in the trash. */
async function findTrashed(key: string): Promise<{ id: string } | ApiResponse> {
  const row = await getDb().project.findFirst({ where: { id: key }, select: { id: true, deleted_at: true } });
  if (!row) return notFound(NOT_FOUND);
  return row.deleted_at ? { id: row.id } : failure(400, 'ERR_PROJECT_NOT_DELETED');
}

async function restoreProject(key: string): Promise<ApiResponse> {
  const row = await findTrashed(key);
  if ('status' in row) return row;
  const slug = await pickFreeSlug(readFormerSlug(await readProjectSlug(row.id)));
  await saveProjectSlug(row.id, slug);
  const restored = await getDb().project.update({ where: { id: row.id }, data: { deleted_at: null, updated_at: new Date() }, include: includeTags });
  return ok(buildProjectResponse(restored, await readProjectFolder(row.id)));
}

async function purgeProject(key: string): Promise<ApiResponse> {
  const row = await findTrashed(key);
  if ('status' in row) return row;
  await getDb().project.delete({ where: { id: row.id } });
  await forgetProjectFolder(row.id);
  await forgetProjectSlug(row.id);
  return ok({ success: true, message: 'Project deleted permanently', purged: true });
}

// The project's own short name counts as free: the form that asks may keep it.
async function readSlugAvailability(row: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const slug = (request.query.get('slug') ?? '').trim();
  if (slug === '' || buildSlug(slug) !== slug) return refused('slug', 'ERR_SLUG_INVALID');
  const holder = await findProjectIdBySlug(slug);
  return ok({ available: holder === null || holder === row.id });
}

async function changeSlug(row: ProjectRow, body: ApiRequest['body']): Promise<ApiResponse> {
  const slug = readString(body.slug).trim();
  if (slug === '' || buildSlug(slug) !== slug) return refused('slug', 'ERR_SLUG_INVALID');
  if (slug !== row.slug) {
    if ((await findProjectIdBySlug(slug)) !== null) return conflict('slug', 'ERR_ALREADY_IN_USE');
    await saveProjectSlug(row.id, slug);
  }
  return ok({ projectId: row.id, slug });
}

async function duplicateProject(row: ProjectRow, request: ApiRequest): Promise<ApiResponse> {
  const parsed = validateBody(duplicateBodySchema, request.body);
  if ('response' in parsed) return parsed.response;
  const { id } = await copyProject(row, parsed.value);
  const copy = (await findProject(id))!;
  return created(buildProjectResponse(copy, await readProjectFolder(id)));
}

/** What only this computer knows of its projects: the short names, and where a new folder goes; null when the path is none of them. */
export async function handleLocalProjectRoot(request: ApiRequest): Promise<ApiResponse | null> {
  const [key, area] = request.segments;
  const { method } = request;
  if (key === 'by-slug' && method === 'GET') {
    const row = area ? await findProject(area) : null;
    return row ? ok({ projectId: row.id, slug: row.slug }) : notFound(NOT_FOUND);
  }
  if (key === 'slugs' && !area && method === 'GET') return ok([...(await listProjectSlugs())].map(([projectId, slug]) => ({ projectId, slug: readFormerSlug(slug) })));
  // Where a new project goes unless the person names a folder: the create dialog shows <root>/<slug>.
  if (key === 'defaults' && method === 'GET') return ok({ folderRoot: projectsRoot() });
  if (key && area === 'slug' && method === 'PUT') {
    const row = await findProject(key);
    return row ? changeSlug(row, request.body) : notFound(NOT_FOUND);
  }
  if (key && area === 'slug-availability' && method === 'GET') {
    const row = await findProject(key);
    return row ? readSlugAvailability(row, request) : notFound(NOT_FOUND);
  }
  return null;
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
    return ok(
      PREDEFINED_TYPES.map((name, index) => ({
        name, label: name[0] + name.slice(1).toLowerCase(), description: null, programmingLanguage: 'universal', sortOrder: index, createdAt: PREDEFINED_SINCE, updatedAt: PREDEFINED_SINCE,
      })),
    );
  }
  if (key === 'trash' && method === 'GET') return listTrash();
  if (!area) {
    const row = await findProject(key);
    if (!row) return notFound(NOT_FOUND);
    if (method === 'GET') return ok(buildProjectResponse(row, await readProjectFolder(row.id)));
    if (method === 'PATCH') {
      const parsed = validateBody(projectPatchSchema, request.body);
      return 'response' in parsed ? parsed.response : updateProject(row, parsed.value);
    }
    if (method === 'DELETE') return trashProject(row);
    return null;
  }
  if (area === 'graph' && method === 'GET') {
    const row = await findProject(key);
    return row ? readGraphAnswer(row) : notFound(NOT_FOUND);
  }
  if (area === 'duplicate' && method === 'POST') {
    const row = await findProject(key);
    return row ? duplicateProject(row, request) : notFound(NOT_FOUND);
  }
  if (area === 'purge' && method === 'DELETE') return purgeProject(key);
  if (area === 'restore' && method === 'POST') return restoreProject(key);
  return null;
}
