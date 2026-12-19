import { existsSync } from 'node:fs';
import path from 'node:path';
import { CliError, EXIT } from '../../../packages/core/src/errors';
import { formatSyncResult, formatWarnings, putWarningsFirst } from '../../../packages/core/src/sync/render';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { findCheckoutRoot } from '../../../packages/cli-kit/src/discovery';
import { runExtension, type Extension } from '../../../packages/cli-kit/src/extension';
import { readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { printOutput, type Flags } from '../../../packages/cli-kit/src/output';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { serveApiLines } from './local-api';
import { importLocalProject, initLocalProject, renderLocalProject } from './local-project';
import { findAppDir, findBuiltServer, findNodeBinary, linkExternals, useBuiltApp } from './server-process';

// The local side of Genara: the web app, the local database, and local projects. The other extensions reach the
// database through the hidden commands `serve api` and `serve render-project`, so only this package carries it.

// The built web app under node, or `next dev` in frontend/ of a checkout; signals reach the child, its exit code is ours.
async function runServe(flags: Flags): Promise<void> {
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

async function runInit(flags: Flags): Promise<void> {
  useBuiltApp();
  const from = readFlag(flags, 'from-spec');
  // From a specification the folder defaults to where the user stands: that is where `genara run` left it.
  const project = from ? await importLocalProject(from, readFlag(flags, 'folder'), readFlag(flags, 'name')) : await initLocalProject(readFlag(flags, 'name') ?? 'new-project', readFlag(flags, 'folder'));
  printOutput(flags, project, [`Created project ${project.name} in ${project.folder}`]);
}

async function runApi(): Promise<void> {
  useBuiltApp();
  await serveApiLines();
}

async function runRenderProject(flags: Flags): Promise<void> {
  useBuiltApp();
  const project = readFlag(flags, 'project');
  if (!project) throw new CliError('usage', 'serve render-project needs --project <slug>');
  const options = { pluginsDir: readFlag(flags, 'plugins'), archives: readList(flags, 'archive'), services: readList(flags, 'services'), dryRun: flags.plan === true };
  const result = putWarningsFirst(await renderLocalProject(project, options));
  printOutput(flags, result, [...formatWarnings(result.warnings), ...formatSyncResult(result), `folder: ${result.folder}`]);
  if (!result.ok) throw buildRenderError(result);
}

export const extension: Extension = {
  package: '@genara-io/cli-serve',
  summary: 'the web app and the local database: serve, init',
  commands: [
    {
      run: runServe,
      spec: {
        name: 'serve',
        summary: 'start the web app on this machine',
        description: 'Starts the Genara web app. It listens on 127.0.0.1 only unless --host says otherwise. Stop it with ctrl-c.',
        positionals: [],
        options: [
          { name: 'port', kind: 'string', value: 'n', description: 'Port to listen on (default 3000, or PORT).' },
          { name: 'host', kind: 'string', value: 'address', description: 'Address to listen on (default 127.0.0.1, or HOST).' },
        ],
        examples: ['genara serve', 'genara serve --port 4000'],
      },
    },
    {
      run: runInit,
      spec: {
        name: 'init',
        summary: 'create a local project and its folder',
        description: 'Creates a project in the local database and a folder with its pointer file. The folder is created under the current directory unless --folder is given.',
        positionals: [{ name: 'name', field: 'name', description: 'Project name (default new-project).' }],
        options: [
          { name: 'name', kind: 'string', value: 'name', description: 'Same as the argument.' },
          { name: 'folder', kind: 'string', value: 'dir', description: 'Folder for the project (default: the name; with --from-spec the current directory).' },
          { name: 'from-spec', kind: 'string', value: 'file', description: 'Create the project from a specification file, every id kept, such as the .genara/spec.json of a linked folder.' },
        ],
        examples: ['genara init shop', 'genara init shop --folder ~/work/shop --json', 'genara init --from-spec .genara/spec.json'],
      },
    },
    {
      run: runApi,
      spec: {
        name: 'serve api',
        hidden: true,
        summary: 'the local project API as JSON lines on stdin and stdout, for other extensions',
        description: 'Reads one request per line ({method, segments, query, body}) and writes one answer per line ({status, body}) until stdin ends.',
        positionals: [],
        options: [],
        examples: [],
      },
    },
    {
      run: runRenderProject,
      spec: {
        name: 'serve render-project',
        hidden: true,
        summary: 'render a local project into its folder, for `genara render --project`',
        description: 'What `genara render --project` runs: the project lives in the local database.',
        positionals: [],
        options: [
          { name: 'project', kind: 'string', value: 'slug|id', description: 'Local project.' },
          { name: 'plan', kind: 'bool', description: 'Show what would change and write nothing.' },
          { name: 'plugins', kind: 'string', value: 'dir', description: 'Directory with one folder per plugin.' },
          { name: 'archive', kind: 'list', value: 'file', description: 'Plugin archive. Repeatable.' },
          { name: 'services', kind: 'list', value: 'ids', description: 'Limit the render to these service ids.' },
        ],
        examples: [],
        exits: [`${EXIT.conflict}  a merge left a .rej file`],
      },
    },
  ],
};

if (import.meta.main) await runExtension(extension, process.argv.slice(2));
