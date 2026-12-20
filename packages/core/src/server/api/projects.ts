import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { getDb } from '../../db';
import { buildSlug, createProject, pickFreeSlug } from '../../projects';
import { PREDEFINED_TYPES } from '../../modeling/predefined';
import { PROJECT_DESCRIPTION_MAX } from '../../schemas/project';
import { conflict, created, notFound, ok, readString, refused, type ApiRequest, type ApiResponse } from './respond';

const NOT_FOUND = 'ERR_PROJECT_NOT_FOUND';

// A description the specification cannot hold is refused here, not later by the render.
const isTooLong = (description: unknown): boolean => typeof description === 'string' && description.trim().length > PROJECT_DESCRIPTION_MAX;
const DESCRIPTION_TOO_LONG = refused('description', 'ERR_PROJECT_DESCRIPTION_TOO_LONG');
const TRASH_DAYS = 21;
const DAY_MS = 24 * 60 * 60 * 1000;

type ProjectRow = { id: string; name: string; slug: string; description: string | null; architecture: string; folder_path: string; created_at: Date; updated_at: Date; deleted_at: Date | null };

const buildProjectResponse = (row: ProjectRow) => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  description: row.description ?? undefined,
  architecture: row.architecture,
  folder: row.folder_path,
  tags: [] as string[],
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

// A path segment names a project by slug or by id.
const findProject = (key: string, deleted = false) =>
  getDb().project.findFirst({ where: { OR: [{ slug: key }, { id: key }], deleted_at: deleted ? { not: null } : null } });

const projectsRoot = (): string => process.env.GENARA_PROJECTS_DIR ?? join(homedir(), 'Genara');

/**
 * The folder a new project goes to: the one asked for, `~` standing for the home, else <projects root>/<slug>.
 * A relative path is refused (the server's working directory means nothing to the person), and so is a folder
 * another project lives in already.
 */
function chooseFolder(asked: string, slug: string): { folder: string } | { refusal: ApiResponse } {
  const wanted = asked.trim();
  if (wanted === '') return { folder: join(projectsRoot(), slug) };
  const folder = wanted === '~' ? homedir() : wanted.startsWith('~/') ? join(homedir(), wanted.slice(2)) : wanted;
  if (!isAbsolute(folder)) return { refusal: refused('folder', 'ERR_PROJECT_FOLDER_NOT_ABSOLUTE') };
  if (existsSync(join(folder, '.genara', 'project.json'))) return { refusal: conflict('folder', 'ERR_PROJECT_FOLDER_IN_USE') };
  return { folder };
}

async function listProjects(request: ApiRequest): Promise<ApiResponse> {
  const page = Math.max(1, Number(request.query.get('page') ?? 1));
  const limit = Math.min(200, Math.max(1, Number(request.query.get('limit') ?? 20)));
  const where = { deleted_at: null };
  const [rows, total] = await Promise.all([
    getDb().project.findMany({ where, orderBy: { created_at: 'desc' }, skip: (page - 1) * limit, take: limit }),
    getDb().project.count({ where }),
  ]);
  return ok({ data: rows.map(buildProjectResponse), total, page, limit });
}

async function createProjectFromRequest(request: ApiRequest): Promise<ApiResponse> {
  const name = readString(request.body.name).trim();
  if (name === '') return refused('name', 'ERR_PROJECT_NAME_REQUIRED');
  if (isTooLong(request.body.description)) return DESCRIPTION_TOO_LONG;
  const wanted = readString(request.body.slug).trim();
  const slug = wanted === '' ? await pickFreeSlug(name) : buildSlug(wanted);
  if (await getDb().project.findFirst({ where: { slug }, select: { id: true } })) return conflict('slug', 'ERR_ALREADY_IN_USE');
  const place = chooseFolder(readString(request.body.folder), slug);
  if ('refusal' in place) return place.refusal;
  const row = await createProject({
    name,
    slug,
    description: readString(request.body.description),
    architecture: readString(request.body.architecture) || undefined,
    folder: place.folder,
  });
  return created(buildProjectResponse(row));
}

async function updateProject(row: ProjectRow, body: ApiRequest['body']): Promise<ApiResponse> {
  if (isTooLong(body.description)) return DESCRIPTION_TOO_LONG;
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
      updated_at: new Date(),
    },
  });
  return ok(buildProjectResponse(updated));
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
  return ok(buildProjectResponse(restored));
}

async function purgeProject(key: string): Promise<ApiResponse> {
  const row = await getDb().project.findFirst({ where: { id: key, deleted_at: { not: null } }, select: { id: true } });
  if (!row) return notFound(NOT_FOUND);
  await getDb().project.delete({ where: { id: row.id } });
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
    if (method === 'GET') return ok(buildProjectResponse(row));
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
