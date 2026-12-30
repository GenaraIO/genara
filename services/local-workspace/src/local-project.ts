import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CliError } from '../../../packages/core/src/errors';
import type { RenderToFolderOptions, RenderToFolderResult } from '../../../packages/core/src/spec/render';
import { openLocalDb } from './local-db';

export type InitProjectResult = { id: string; name: string; slug: string; folder: string };

/** Renders one local project, found by slug or id, into its folder; this process loads the plugins. */
export async function renderLocalProject(project: string, options: RenderToFolderOptions): Promise<RenderToFolderResult> {
  const projectId = await findLocalProjectId(project);
  const { renderProjectToFolder } = await import('../../../packages/core/src/spec/render');
  return renderProjectToFolder(projectId, resolveOptionPaths(options));
}

/** The files the last render of a local project left in its folder, without the edits made since. */
export async function renderLastProject(project: string, options: RenderToFolderOptions): Promise<{ rendered?: Record<string, string>; errors: string[] }> {
  const projectId = await findLocalProjectId(project);
  const { renderLastSnapshot } = await import('../../../packages/core/src/spec/render');
  return renderLastSnapshot(projectId, resolveOptionPaths(options));
}

/** The id of a local project, found by slug or id. */
export async function findLocalProjectId(project: string): Promise<string> {
  const db = await openLocalDb();
  const { findProjectIdBySlug } = await import('../../../packages/core/src/project-slugs');
  const row = await db.project.findFirst({ where: { id: { in: [(await findProjectIdBySlug(project)) ?? project, project] }, deleted_at: null }, select: { id: true } });
  if (!row) throw new CliError('not_found', `no project called ${project}`, 'It must be a local project: list them with `genara model projects list`, or create one with `genara init <name>`.');
  return row.id;
}

/** Creates one local project in the database and its folder with the pointer file; the folder is resolved where the user stands. */
export async function initLocalProject(name: string, folder: string | undefined): Promise<InitProjectResult> {
  await openLocalDb();
  const { createProject } = await import('../../../packages/core/src/projects');
  const project = await createProject({ name, folder: path.resolve(folder ?? name) });
  return { id: project.id, name: project.name, slug: project.slug, folder: project.folder };
}

// Paths on the command line are relative to where the user stands.
const resolveOptionPaths = (options: RenderToFolderOptions): RenderToFolderOptions => ({
  ...options,
  pluginsDir: options.pluginsDir ? path.resolve(options.pluginsDir) : undefined,
});

/** Creates a local project as a copy of a specification file, every id new; the folder gets the pointer file. */
export async function importLocalProject(file: string, folder: string | undefined, name: string | undefined): Promise<InitProjectResult> {
  await openLocalDb();
  const { readFile } = await import('node:fs/promises');
  let spec: unknown;
  try {
    spec = JSON.parse(await readFile(path.resolve(file), 'utf8'));
  } catch (error) {
    throw new CliError('usage', `${file} is no readable specification: ${error instanceof Error ? error.message : String(error)}`, 'Give a JSON file as `genara run` or the export writes it, such as .genara/spec.json.');
  }
  const { importProjectSpecification } = await import('../../../packages/core/src/spec/import');
  const project = await importProjectSpecification(spec as never, { folder: path.resolve(folder ?? '.'), name });
  return { id: project.id, name: project.name, slug: project.slug, folder: project.folder };
}

export type FolderProject = { slug: string; name: string; note?: string };

/**
 * The local project of a folder, ready for the web app: what `genara studio` opens when it starts in a project folder.
 * A local project the database lacks (a cloned repository) is created from the folder's .genara/spec.json as a copy
 * with ids of its own, and the folder's pointer names the copy. Null outside a folder of a local project: a project of
 * the platform is not copied, the platform shows it (`genara studio` opens it there).
 */
export async function prepareFolderProject(cwd: string): Promise<FolderProject | null> {
  const { backendOf, findProjectRoot, readProjectState } = await import('../../../packages/core/src/config');
  const root = findProjectRoot(cwd);
  const state = root ? readProjectState(root) : null;
  if (!root || !state || backendOf(state) !== 'local') return null;
  const db = await openLocalDb();
  const row = await db.project.findFirst({ where: { id: state.projectId, deleted_at: null } });
  const { readProjectSlug } = await import('../../../packages/core/src/project-slugs');
  if (row) return { slug: await readProjectSlug(row.id), name: row.name };
  const spec = readFolderSpec(root);
  if (!spec) return null;
  const { importProjectSpecification } = await import('../../../packages/core/src/spec/import');
  const created = await importProjectSpecification(spec.value as never, { folder: root, replacing: state.projectId });
  return { slug: created.slug, name: created.name, note: `created from ${spec.file} as a project of its own; .genara/project.json names it now` };
}

function readFolderSpec(root: string): { file: string; value: unknown } | null {
  const file = path.join(root, '.genara', 'spec.json');
  if (!existsSync(file)) return null;
  try {
    return { file: path.relative(process.cwd(), file) || file, value: JSON.parse(readFileSync(file, 'utf8')) };
  } catch {
    return null;
  }
}
