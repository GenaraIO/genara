import { existsSync } from 'node:fs';
import path from 'node:path';
import { CliError, EXIT } from '../../../packages/core/src/errors';
import { formatSyncResult, formatWarnings, putWarningsFirst } from '../../../packages/core/src/sync/render';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { findCheckoutRoot } from '../../../packages/cli-kit/src/discovery';
import { readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { printOutput, type Flags } from '../../../packages/cli-kit/src/output';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { serveApiLines } from './local-api';
import { importLocalProject, initLocalProject, renderLocalProject } from './local-project';
import { findAppDir, findBuiltServer, findNodeBinary, linkExternals, useBuiltApp } from './server-process';

// The local side of Genara: the web app, the local database, and local projects. The other extensions reach the
// database through the hidden commands `serve api` and `serve render-project`, so only this package carries it.

// The built web app under node, or `next dev` in frontend/ of a checkout; signals reach the child, its exit code is ours.
export async function runServe(flags: Flags): Promise<void> {
  const port = readFlag(flags, 'port') ?? process.env.PORT ?? '3000';
  const host = readFlag(flags, 'host') ?? process.env.HOST ?? '127.0.0.1';
  const built = findBuiltServer();
  const root = findCheckoutRoot();
  const frontend = root && path.join(root, 'packages', 'frontend');
  if (!built && !(frontend && existsSync(frontend))) throw new CliError('usage', 'this installation carries no web app', 'Reinstall it: genara extension install serve, or set GENARA_APP_DIR to a built web app.');
  if (!built) {
    process.exitCode = await runInherited(['bunx', 'next', 'dev', '-H', host, '-p', port], { cwd: frontend!, forwardSignals: true });
    return;
  }
  const appDir = findAppDir(built);
  linkExternals(appDir);
  process.exitCode = await runInherited([findNodeBinary(), built], { env: { ...process.env, PORT: port, HOSTNAME: host, GENARA_APP_DIR: appDir }, forwardSignals: true });
}

export async function runInit(flags: Flags): Promise<void> {
  useBuiltApp();
  const from = readFlag(flags, 'from-spec');
  // From a specification the folder defaults to where the user stands: that is where `genara run` left it.
  const project = from ? await importLocalProject(from, readFlag(flags, 'folder'), readFlag(flags, 'name')) : await initLocalProject(readFlag(flags, 'name') ?? 'new-project', readFlag(flags, 'folder'));
  printOutput(flags, project, [`Created project ${project.name} in ${project.folder}`]);
}

export async function runApi(): Promise<void> {
  useBuiltApp();
  await serveApiLines();
}

export async function runRenderProject(flags: Flags): Promise<void> {
  useBuiltApp();
  const project = readFlag(flags, 'project');
  if (!project) throw new CliError('usage', 'serve render-project needs --project <slug>');
  const options = { pluginsDir: readFlag(flags, 'plugins'), archives: readList(flags, 'archive'), services: readList(flags, 'services'), dryRun: flags.plan === true };
  const result = putWarningsFirst(await renderLocalProject(project, options));
  printOutput(flags, result, [...formatWarnings(result.warnings), ...formatSyncResult(result), `folder: ${result.folder}`]);
  if (!result.ok) throw buildRenderError(result);
}
