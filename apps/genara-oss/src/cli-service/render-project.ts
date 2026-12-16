import path from 'node:path';
import { CliError } from '../../lib/cli/errors';
import { findBuiltServer, startTemporaryServer } from '../../lib/cli/server-process';
import type { RenderToFolderOptions, RenderToFolderResult } from '../../lib/spec/render';
import { openLocalDb } from './local-db';

export type InitProjectResult = { id: string; name: string; slug: string; folder: string };

/** Renders one local project, found by slug or id, into its folder; this process loads the plugins. */
export async function renderLocalProject(project: string, options: RenderToFolderOptions): Promise<RenderToFolderResult> {
  const db = await openLocalDb();
  const row = await db.project.findFirst({ where: { OR: [{ slug: project }, { id: project }], deleted_at: null } });
  if (!row) throw new CliError('not_found', `no project called ${project}`, 'It must be a local project: list them in the web app, or create one with `genara init <name>`.');
  const { renderProjectToFolder } = await import('../../lib/spec/render');
  return renderProjectToFolder(row.id, options);
}

/** Creates one local project in the database and its folder with the pointer file. */
export async function initLocalProject(name: string, folder: string | undefined): Promise<InitProjectResult> {
  await openLocalDb();
  const { createProject } = await import('../../lib/projects');
  const project = await createProject({ name, folder });
  return { id: project.id, name: project.name, slug: project.slug, folder: project.folder_path };
}

// Paths on the command line are relative to where the user stands; the web app runs elsewhere.
const resolveOptionPaths = (options: RenderToFolderOptions): RenderToFolderOptions => ({
  ...options,
  pluginsDir: options.pluginsDir ? path.resolve(options.pluginsDir) : undefined,
  archives: options.archives?.map((file) => path.resolve(file)),
});

type ErrorBody = { error?: { code: string; message: string; hint?: string | null } };

/**
 * The compiled program cannot resolve packages for plugin code loaded from disk and carries no SQLite driver, node can and does.
 * So it starts the shipped web app under node for the length of one command and asks it.
 */
async function postThroughServer<T>(server: string, route: string, body: unknown): Promise<T> {
  const running = await startTemporaryServer(server);
  try {
    const response = await fetch(`${running.url}/api/cli-service/${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-genara-cli-token': running.token },
      body: JSON.stringify(body),
    });
    const answer = (await response.json()) as T & ErrorBody;
    if (!response.ok) throw new CliError(answer.error?.code ?? 'error', answer.error?.message ?? `the web app answered ${response.status}`, answer.error?.hint ?? undefined);
    return answer;
  } finally {
    running.stop();
  }
}

/** The shipped web app, or null from a checkout; GENARA_RENDER_INLINE forces this process. */
export function findServerForCommand(): string | null {
  if (process.env.GENARA_RENDER_INLINE) return null;
  const server = findBuiltServer();
  // The npm command line carries no database driver: without the studio there is nothing to open.
  if (!server && !process.versions.bun) throw new CliError('usage', 'the web app is not installed', 'Run `npm install -g @genara-io/studio`, or set GENARA_APP_DIR to its folder.');
  return server;
}

/** Under the compiled program the render runs in the web app's node process; from a checkout it runs here. */
export async function renderProjectForCommand(project: string, options: RenderToFolderOptions): Promise<RenderToFolderResult> {
  const server = findServerForCommand();
  return server ? postThroughServer(server, 'render-project', { project, options: resolveOptionPaths(options) }) : renderLocalProject(project, resolveOptionPaths(options));
}

/** Same split for init: the folder is resolved here, where the user stands. */
export async function initProjectForCommand(name: string, folder: string | undefined): Promise<InitProjectResult> {
  const resolved = path.resolve(folder ?? name);
  const server = findServerForCommand();
  return server ? postThroughServer(server, 'init-project', { name, folder: resolved }) : initLocalProject(name, resolved);
}
