import { existsSync } from 'node:fs';
import path from 'node:path';
import { CliError, EXIT } from '../../../packages/core/src/errors';
import { formatSyncResult, formatWarnings, putWarningsFirst } from '../../../packages/core/src/sync/render';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { findCheckoutRoot } from '../../../packages/cli-kit/src/discovery';
import { askText, askYesNo, readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isJson, isYes, printOutput, type Flags } from '../../../packages/cli-kit/src/output';
import { hasTerminal } from '../../../packages/cli-kit/src/prompt';
import { assertFolderFree, readFolderProject, resolveProjectFolder } from '../../../packages/core/src/project-folder';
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

/** How init asks; a test passes answers instead of a terminal. */
export type InitQuestions = { text: (question: string, fallback: string) => Promise<string>; yes: (question: string) => Promise<boolean> };

const TERMINAL: InitQuestions = { text: askText, yes: (question) => askYesNo(question, true) };

/** The folder init suggests: where the user stands, unless that folder belongs to a project already. */
export const suggestFolder = (cwd: string, name: string): string =>
  readFolderProject(cwd) ? `./${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project'}` : '.';

export type InitPlan = { name?: string; folder: string };

/**
 * What init creates. In a terminal it asks for what the command line left out (name, folder) and then whether to go
 * on, as npm init does; with --yes, --json or without a terminal it takes the defaults: the folder where the user
 * stands, named after it. Returns null when the user says no.
 */
export async function planInit(flags: Flags, cwd: string, questions: InitQuestions | undefined): Promise<InitPlan | null> {
  const fromSpec = readFlag(flags, 'from-spec') !== undefined;
  let name = readFlag(flags, 'name');
  let folder = readFlag(flags, 'folder');
  if (!questions) return { name: name ?? (fromSpec ? undefined : path.basename(path.resolve(cwd, folder ?? '.'))), folder: folder ?? '.' };
  // From a specification the name comes from the spec unless given.
  if (!fromSpec && name === undefined) name = await questions.text('Project name', path.basename(path.resolve(cwd, folder ?? '.')));
  if (folder === undefined) folder = await questions.text('Folder', suggestFolder(cwd, name ?? 'project'));
  const target = resolveProjectFolder(folder, cwd);
  // Refused before the question, by the same rule createProject keeps (a spec's own folder is the import's to judge).
  if (!fromSpec) assertFolderFree(target);
  console.log('');
  console.log(`  Project  ${name ?? '(the name in the specification)'}`);
  console.log(`  Folder   ${target}${existsSync(target) ? '' : ' (created)'}`);
  console.log('');
  return (await questions.yes('Create it? [Y/n] ')) ? { name, folder } : null;
}

export async function runInit(flags: Flags, questions: InitQuestions | undefined = hasTerminal() && !isJson(flags) && !isYes(flags) ? TERMINAL : undefined): Promise<void> {
  useBuiltApp();
  const plan = await planInit(flags, process.cwd(), questions);
  if (!plan) {
    console.log('Nothing created.');
    return;
  }
  const from = readFlag(flags, 'from-spec');
  const project = from ? await importLocalProject(from, plan.folder, plan.name) : await initLocalProject(plan.name!, plan.folder);
  printOutput(flags, project, [`Created project ${project.name} in ${project.folder}`, ...(questions ? ['Next: `genara serve` opens it in the web app.'] : [])]);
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
