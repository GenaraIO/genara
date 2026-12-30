import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { CliError, EXIT } from '../../../packages/core/src/errors';
import { formatSyncResult, formatWarnings, putWarningsFirst } from '../../../packages/core/src/sync/render';
import { offerAgentSkill } from '../../../packages/cli-kit/src/agent-skill';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { findCheckoutRoot } from '../../../packages/cli-kit/src/discovery';
import { askText, askYesNo, readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isJson, isYes, printOutput, type Flags } from '../../../packages/cli-kit/src/output';
import { hasTerminal } from '../../../packages/cli-kit/src/prompt';
import { openBrowser } from '../../../packages/cli-kit/src/browser';
import { assertFolderFree, readFolderProject, resolveProjectFolder } from '../../../packages/core/src/project-folder';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { serveApiLines } from './local-api';
import { backendOf, findProjectRoot, readCredentials, readProjectState, requireCredentials, type Credentials } from '../../../packages/core/src/config';
import { DEFAULT_API_BASE, fetchProject } from '../../../packages/cli-kit/src/platform';
import { findLocalProjectId, importLocalProject, initLocalProject, prepareFolderProject, renderLastProject, renderLocalProject } from './local-project';
import { watchProjectChanges } from '../../../packages/core/src/sync/changes';
import { formatMoved, moveProject, planMove, type MovePlan } from './move';
import { findAppDir, findBuiltServer, findNodeBinary, linkExternals, useBuiltApp } from './server-process';

// The local side of Genara: the web app, the local database, and local projects. The other extensions reach the
// database through the hidden commands `studio api`, `studio render-project` and `studio move-project`, so only this package carries it.

/** The address a person opens: a wildcard host is reached on localhost. */
export const studioAddress = (host: string, port: string): string => `http://${['0.0.0.0', '::', ''].includes(host) ? 'localhost' : host.includes(':') ? `[${host}]` : host}:${port}`;

/**
 * Waits until the web app answers at the address, then says where it is and opens it in the browser: only in a
 * terminal, and not with BROWSER=none (as create-react-app and Vite). Gives up quietly when the app stops or never
 * answers; its own output says why.
 */
export async function announceWhenReady(
  url: string,
  options: { open: boolean; page?: string; running?: () => boolean; reachable?: (url: string) => Promise<boolean>; openUrl?: (url: string) => void; say?: (line: string) => void; tries?: number; pause?: number } = { open: false },
): Promise<boolean> {
  const reachable = options.reachable ?? ((target: string) => fetch(target, { method: 'HEAD' }).then(() => true, () => false));
  const say = options.say ?? ((line: string) => process.stderr.write(`${line}\n`));
  const running = options.running ?? (() => true);
  for (let attempt = 0; attempt < (options.tries ?? 240) && running(); attempt += 1) {
    if ((await reachable(url)) && running()) {
      say(`Genara Studio is running at ${url}${options.page ?? ''} (ctrl-c stops it)`);
      if (options.open) (options.openUrl ?? openBrowser)(`${url}${options.page ?? ''}`);
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, options.pause ?? 500));
  }
  return false;
}

/** Whether nothing listens on the port yet: a listen that succeeds and is closed again at once. */
export const isPortFree = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, host, () => probe.close(() => resolve(true)));
  });

/** Whether a Genara Studio answers at the address: its project API names the folder new projects go into. */
export async function isGenaraStudio(url: string): Promise<boolean> {
  try {
    const answer = await fetch(`${url}/api/project-local/defaults`, { signal: AbortSignal.timeout(2000) });
    const body = (await answer.json()) as { folderRoot?: unknown };
    return answer.ok && typeof body.folderRoot === 'string';
  } catch {
    return false;
  }
}

const PORTS_TRIED = 20;

export type PortChoice = { port: string; running?: string; moved?: string };

/**
 * Where the web app starts. A taken port is never reported as a running studio: a Genara Studio there is opened
 * instead of starting a second, else the next free port is taken; a port named with --port that is taken is refused.
 */
export async function choosePort(host: string, wanted: string, named: boolean, deps: { free?: typeof isPortFree; studio?: typeof isGenaraStudio } = {}): Promise<PortChoice> {
  const free = deps.free ?? isPortFree;
  const studio = deps.studio ?? isGenaraStudio;
  const first = Number(wanted);
  if (await free(host, first)) return { port: wanted };
  if (await studio(studioAddress(host, wanted))) return { port: wanted, running: studioAddress(host, wanted) };
  if (named) throw new CliError('usage', `port ${wanted} is taken by another program`, 'Name a free one with --port, or stop what listens there.');
  for (let port = first + 1; port <= first + PORTS_TRIED; port += 1) if (await free(host, port)) return { port: String(port), moved: wanted };
  throw new CliError('usage', `ports ${first} to ${first + PORTS_TRIED} are taken`, 'Name a free one with --port.');
}

// The built web app under node, or `next dev` in frontend/ of a checkout; signals reach the child, its exit code is ours.
export async function runStudio(flags: Flags): Promise<void> {
  const host = readFlag(flags, 'host') ?? process.env.HOST ?? '127.0.0.1';
  const named = readFlag(flags, 'port') ?? process.env.PORT;
  const choice = await choosePort(host, named ?? '3000', named !== undefined);
  const port = choice.port;
  const built = findBuiltServer();
  const root = findCheckoutRoot();
  const frontend = root && path.join(root, 'packages', 'frontend');
  if (!built && !(frontend && existsSync(frontend))) throw new CliError('usage', 'this installation carries no web app', 'Reinstall it: genara extension install local-workspace, or set GENARA_APP_DIR to a built web app.');
  const command = built ? [findNodeBinary(), built] : ['bunx', 'next', 'dev', '-H', host, '-p', port];
  const appDir = built ? findAppDir(built) : undefined;
  if (appDir) linkExternals(appDir);
  // In a folder of a local project the web app opens on it. A project of the platform is not copied here: the
  // platform's page of it opens instead, and the local web app starts all the same, for the local projects.
  useBuiltApp();
  const platformPage = await findPlatformPage(process.cwd());
  const folderProject = platformPage
    ? null
    : await prepareFolderProject(process.cwd()).catch((error: unknown) => {
        process.stderr.write(`genara: the project of this folder cannot be shown: ${error instanceof Error ? error.message : String(error)}\n`);
        return null;
      });
  if (folderProject) process.stderr.write(`Project ${folderProject.name}${folderProject.note ? `: ${folderProject.note}` : ''}\n`);
  const page = folderProject ? `/project/${encodeURIComponent(folderProject.slug)}` : '';
  const open = hasTerminal() && process.env.BROWSER !== 'none';
  if (platformPage) {
    process.stderr.write(`${platformPage.note} ${platformPage.url}\n`);
    if (open) openBrowser(platformPage.url);
  }
  if (choice.running) {
    process.stderr.write(`Genara Studio is running already at ${choice.running}${page}\n`);
    if (open && !platformPage) openBrowser(`${choice.running}${page}`);
    return;
  }
  if (choice.moved) process.stderr.write(`Port ${choice.moved} is taken, Genara Studio starts on ${port}.\n`);
  const running = runInherited(command, built ? { env: { ...process.env, PORT: port, HOSTNAME: host, GENARA_APP_DIR: appDir }, forwardSignals: true } : { cwd: frontend!, forwardSignals: true });
  let stopped = false;
  const stop = (): void => void (stopped = true);
  running.then(stop, stop);
  void announceWhenReady(studioAddress(host, port), { open: open && !platformPage, running: () => !stopped, page: page || undefined });
  process.exitCode = await running;
}

export type PlatformPage = { url: string; note: string };

/**
 * The page of the folder's platform project on the platform, `<platform>/project/<owner>/<slug>`; null outside a folder
 * of a platform project. Without a login, or when the platform does not answer, its list of projects.
 */
export async function findPlatformPage(cwd: string, credentials: Credentials | null = readCredentials(), lookUp: typeof fetchProject = fetchProject): Promise<PlatformPage | null> {
  const root = findProjectRoot(cwd);
  const state = root ? readProjectState(root) : null;
  if (!state || backendOf(state) !== 'cloud') return null;
  const base = (credentials?.apiBase ?? DEFAULT_API_BASE).replace(/\/$/, '');
  if (!credentials) return { url: `${base}/projects`, note: 'The project of this folder lives on the platform; after genara login, genara studio opens it directly. The projects of the platform:' };
  try {
    const project = await lookUp(credentials, state.projectId);
    if (project.owner && project.slug) return { url: `${base}/project/${encodeURIComponent(project.owner.name)}/${encodeURIComponent(project.slug)}`, note: `${project.name} lives on the platform:` };
  } catch {
    // The list of projects instead, below.
  }
  return { url: `${base}/projects`, note: `Project ${state.projectId} lives on the platform, which lists it among its projects:` };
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
  printOutput(flags, project, formatCreated(project));
  await offerAgentSkill(project.folder, flags, questions?.yes);
}

/** What init made, with the slug commands take (it may differ from the name: shop-2 when shop exists), and what comes next. */
export function formatCreated(project: { name: string; slug: string; folder: string }): string[] {
  return [
    `Created project ${project.name} (slug ${project.slug}) in ${project.folder}`,
    'Next, in that folder:',
    '  genara install genara/nestjs         a plugin that renders the model as code',
    '  genara model                         the language of the model, and what the project still lacks',
    '  genara model apply model.yaml        the whole model from one file',
    '  genara pull                          the code, into the folder',
    '  genara studio                        all of it in the web app',
  ];
}

/** What is about to leave the computer, shown before the question. */
export const formatMovePlan = (plan: MovePlan, apiBase: string): string[] => [
  `  Project    ${plan.name}${plan.slug ? ` (slug ${plan.slug})` : ''}`,
  `  Folder     ${plan.folder}`,
  `  Owner      ${plan.organization?.handle ?? 'you'}`,
  `  Platform   ${apiBase}`,
  ...(plan.emptyVariables.length > 0 ? [`  Values to enter there: ${plan.emptyVariables.join(', ')}`] : []),
  '  The local project goes to the trash. Its history does not come along.',
];

export async function runMoveProject(flags: Flags): Promise<void> {
  useBuiltApp();
  const project = readFlag(flags, 'project');
  if (!project) throw new CliError('usage', 'studio move-project needs --project <slug>');
  const credentials = requireCredentials();
  const plan = await planMove({ project, slug: readFlag(flags, 'slug'), organization: readFlag(flags, 'organization') }, credentials);
  if (flags.plan === true) {
    const lines = formatMovePlan(plan, credentials.apiBase);
    printOutput(flags, { name: plan.name, folder: plan.folder, lines }, lines);
    return;
  }
  const result = await moveProject(credentials, plan);
  printOutput(flags, { ...result, lines: formatMoved(result) }, formatMoved(result));
}

export async function runApi(): Promise<void> {
  useBuiltApp();
  await serveApiLines();
}

export async function runRenderProject(flags: Flags): Promise<void> {
  useBuiltApp();
  const project = readFlag(flags, 'project');
  if (!project) throw new CliError('usage', 'studio render-project needs --project <slug>');
  const options = { pluginsDir: readFlag(flags, 'plugins'), services: readList(flags, 'services'), dryRun: flags.plan === true };
  if (flags.rendered === true) {
    const last = await renderLastProject(project, options);
    printOutput(flags, last, Object.keys(last.rendered ?? {}));
    if (last.errors.length > 0) throw buildRenderError(last, { quiet: flags.quiet === true });
    return;
  }
  const result = putWarningsFirst(await renderLocalProject(project, options));
  printOutput(flags, result, [...formatWarnings(result.warnings), `folder: ${result.folder}`, ...formatSyncResult(result)]);
  if (!result.ok) throw buildRenderError(result, { quiet: flags.quiet === true });
}

/**
 * `studio changes`: one JSON line on stdout for every change of the project, until ctrl-c or the end of stdin, so the
 * process that reads it (genara watch) ends it by closing the pipe. It is the local twin of the platform's change stream.
 */
export async function runChanges(flags: Flags, write: (line: string) => void = (line) => void process.stdout.write(`${line}\n`)): Promise<void> {
  useBuiltApp();
  const project = readFlag(flags, 'project');
  if (!project) throw new CliError('usage', 'studio changes needs --project <slug>');
  const projectId = await findLocalProjectId(project);
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.stdin.on('end', stop).on('close', stop).resume();
  write(JSON.stringify({ event: 'ready', projectId }));
  await watchProjectChanges(projectId, () => write(JSON.stringify({ event: 'change', projectId, at: new Date().toISOString() })), controller.signal, {
    onError: (error) => process.stderr.write(`genara: the local database could not be read: ${error instanceof Error ? error.message : String(error)}\n`),
  });
  process.stdin.pause();
}
