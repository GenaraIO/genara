import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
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

export type FolderProject = { slug: string; name: string; note?: string };

/**
 * What to do with changes made in the web app to the copy of a platform project, once a newer `genara run` pulled a
 * changed model: replace says yes without asking (`genara studio --refresh`); ask puts the question in a terminal.
 * Without either the copy and its changes stay.
 */
export type CopyChoice = { replace?: boolean; ask?: (question: string) => Promise<boolean> };

/**
 * The project of a folder, ready for the web app: what `genara studio` opens when it starts in a project folder.
 * - backend local: the project of the local database; a project the database lacks (a cloned repository) is created
 *   from the folder's .genara/spec.json, every id kept.
 * - backend cloud (or a local project linked to the platform): the model lives on the platform; the web app shows its
 *   copy from .genara/spec.json, as the last `genara run` pulled it, refreshed whenever that file changed.
 * Null outside a project folder, or when there is nothing to show.
 */
export async function prepareFolderProject(cwd: string, choice: CopyChoice = {}): Promise<FolderProject | null> {
  const { backendOf, findProjectRoot, readProjectState } = await import('../../../packages/core/src/config');
  const root = findProjectRoot(cwd);
  const state = root ? readProjectState(root) : null;
  if (!root || !state) return null;
  const db = await openLocalDb();
  const local = backendOf(state) === 'local';
  const row = await db.project.findFirst({ where: { id: state.projectId, deleted_at: null } });
  const spec = readFolderSpec(root);
  if (local && row) return { slug: row.slug, name: row.name };
  if (!spec) return row ? { slug: row.slug, name: row.name } : null;
  const { importProjectSpecification } = await import('../../../packages/core/src/spec/import');
  if (local) {
    const created = await importProjectSpecification(spec.value as never, { folder: root, projectId: state.projectId });
    return { slug: created.slug, name: created.name, note: `created from ${spec.file}` };
  }
  // A copy of a platform project: replaced when the specification changed since it was taken.
  const { readMirror, writeMirror } = await import('./mirrors');
  const mirror = readMirror(state.projectId);
  const pulled = `the model as the last \`genara run\` pulled it (${spec.modified.toISOString()}); edit it with \`genara model\`, changes in the web app stay local`;
  if (row && mirror?.specSha === spec.sha) return { slug: row.slug, name: row.name, note: pulled };
  // Changes made in the web app since the copy was taken are lost when it is replaced: asked first, kept otherwise.
  const changed = row && mirror ? await db.entityVersion.count({ where: { project_id: state.projectId, created_at: { gt: mirror.takenAt } } }) : 0;
  if (row && changed > 0 && !choice.replace) {
    const question = `The model on the platform changed since this copy was taken. Replace the copy and its ${changed} change${changed === 1 ? '' : 's'} made in the web app?`;
    if (!(choice.ask && (await choice.ask(question)))) {
      return { slug: row.slug, name: row.name, note: `the copy with its ${changed} change${changed === 1 ? '' : 's'} made in the web app, not the newer model the last \`genara run\` pulled; \`genara studio --refresh\` replaces it` };
    }
  }
  if (row) await db.project.delete({ where: { id: row.id } });
  const created = await importProjectSpecification(spec.value as never, { folder: root, projectId: state.projectId, slug: row?.slug });
  writeMirror(state.projectId, spec.sha);
  return { slug: created.slug, name: created.name, note: pulled };
}

function readFolderSpec(root: string): { file: string; value: unknown; sha: string; modified: Date } | null {
  const file = path.join(root, '.genara', 'spec.json');
  if (!existsSync(file)) return null;
  const text = readFileSync(file, 'utf8');
  try {
    return { file: path.relative(process.cwd(), file) || file, value: JSON.parse(text), sha: createHash('sha256').update(text).digest('hex'), modified: statSync(file).mtime };
  } catch {
    return null;
  }
}
