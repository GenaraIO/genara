import path from 'node:path';
import { CliError } from '../../../packages/core/src/errors';
import type { RenderToFolderOptions, RenderToFolderResult } from '../../../packages/core/src/spec/render';
import { openLocalDb } from './local-db';

export type InitProjectResult = { id: string; name: string; slug: string; folder: string };

/** Renders one local project, found by slug or id, into its folder; this process loads the plugins. */
export async function renderLocalProject(project: string, options: RenderToFolderOptions): Promise<RenderToFolderResult> {
  const db = await openLocalDb();
  const row = await db.project.findFirst({ where: { OR: [{ slug: project }, { id: project }], deleted_at: null } });
  if (!row) throw new CliError('not_found', `no project called ${project}`, 'It must be a local project: list them with `genara model projects list`, or create one with `genara init <name>`.');
  const { renderProjectToFolder } = await import('../../../packages/core/src/spec/render');
  return renderProjectToFolder(row.id, resolveOptionPaths(options));
}

/** Creates one local project in the database and its folder with the pointer file; the folder is resolved where the user stands. */
export async function initLocalProject(name: string, folder: string | undefined): Promise<InitProjectResult> {
  await openLocalDb();
  const { createProject } = await import('../../../packages/core/src/projects');
  const project = await createProject({ name, folder: path.resolve(folder ?? name) });
  return { id: project.id, name: project.name, slug: project.slug, folder: project.folder_path };
}

// Paths on the command line are relative to where the user stands.
const resolveOptionPaths = (options: RenderToFolderOptions): RenderToFolderOptions => ({
  ...options,
  pluginsDir: options.pluginsDir ? path.resolve(options.pluginsDir) : undefined,
  archives: options.archives?.map((file) => path.resolve(file)),
});

/** Creates a local project from a specification file, every id kept; the folder gets the pointer file. */
export async function importLocalProject(file: string, folder: string | undefined, name: string | undefined): Promise<InitProjectResult> {
  await openLocalDb();
  const { readFile } = await import('node:fs/promises');
  let spec: unknown;
  try {
    spec = JSON.parse(await readFile(path.resolve(file), 'utf8'));
  } catch (error) {
    throw new CliError('usage', `${file} is no readable specification: ${error instanceof Error ? error.message : String(error)}`, 'Give a JSON file as `genara run` or the export writes it, such as .genara/spec.json.');
  }
  const { importProjectSpecification, SpecImportError } = await import('../../../packages/core/src/spec/import');
  try {
    const project = await importProjectSpecification(spec as never, { folder: path.resolve(folder ?? '.'), name });
    return { id: project.id, name: project.name, slug: project.slug, folder: project.folder };
  } catch (error) {
    if (error instanceof SpecImportError && error.code === 'ERR_PROJECT_EXISTS') throw new CliError('conflict_exists', error.message, 'Delete it first with `genara model projects delete <id>`, or keep working on it.');
    throw error;
  }
}
