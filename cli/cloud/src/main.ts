import { assertCommandLine, CliError, EXIT, isNetworkText } from '../../../packages/core/src/errors';
import { buildFormatQuestion, readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { runExtension, type Extension } from '../../../packages/cli-kit/src/extension';
import { isColor, isJson, printOutput, writeLine, type Flags } from '../../../packages/cli-kit/src/output';
import { formatProjectLines, runLink } from './link';
import { loginCommand } from './login';
import { publishCommand } from './publish';
import { assertNoConflicts, confirmFormatCommands, runOnce } from './run';
import { watchCommand } from './watch';

// The platform side of Genara: sign in, bind a folder to a platform project, pull its render, publish plugins.

async function runLogin(flags: Flags): Promise<void> {
  assertCommandLine();
  const pat = typeof flags.pat === 'string' ? flags.pat : flags.pat === true;
  const result = await loginCommand(readFlag(flags, 'apiBase'), { pat, password: flags.password === true, logout: flags.logout === true });
  printOutput(flags, result, []);
}

async function runLinkCommand(flags: Flags): Promise<void> {
  assertCommandLine();
  const list = flags.list === true || (isJson(flags) && readFlag(flags, 'projectId') === undefined);
  const result = await runLink(process.cwd(), { ref: readFlag(flags, 'projectId'), serviceIds: readList(flags, 'serviceIds') ?? [], list, color: isColor(flags) });
  if (!result.linked) printOutput(flags, result, result.projects.length > 0 ? formatProjectLines(result.projects) : ['no projects'], { data: true });
  else printOutput(flags, result, []);
}

async function runRun(flags: Flags): Promise<void> {
  assertCommandLine();
  await confirmFormatCommands(process.cwd(), buildFormatQuestion(flags));
  const outcome = await runOnce(process.cwd());
  printOutput(flags, outcome, []);
  assertNoConflicts(outcome);
}

async function runWatch(flags: Flags): Promise<void> {
  assertCommandLine();
  await confirmFormatCommands(process.cwd(), buildFormatQuestion(flags));
  await watchCommand(process.cwd(), { onPull: isJson(flags) ? (outcome) => writeLine(JSON.stringify({ event: 'pull', ...outcome })) : undefined });
}

async function runPublish(flags: Flags): Promise<void> {
  const result = await publishCommand(readFlag(flags, 'catalogDir') ?? readFlag(flags, 'dir') ?? 'plugins');
  printOutput(flags, result, [
    `publishing from ${result.root} to ${result.registry ?? 'no registry'}`,
    ...result.published.map((entry) => `  published ${entry}`),
    ...result.unchanged.map((entry) => `  unchanged ${entry}`),
    ...result.failed.map((entry) => `  failed    ${entry}`),
  ]);
  if (!result.ok) {
    const unreachable = result.failed.some(isNetworkText);
    throw new CliError(unreachable ? 'network' : 'publish_failed', `${result.failed.length} plugin(s) did not publish`, unreachable ? 'Check GENARA_REGISTRY_URL and the connection.' : 'See the failed lines above for each reason.');
  }
}

export const extension: Extension = {
  package: '@genara-io/cli-cloud',
  summary: 'the Genara platform: sign in, link a folder, pull renders, publish plugins',
  commands: [
    {
      run: runLogin,
      spec: {
        name: 'login',
        summary: 'sign in to the Genara platform, or sign out',
        description: 'Stores the login in ~/.genara/credentials.json (GENARA_HOME moves it). Without a terminal only --pat and GENARA_PAT work.',
        positionals: [{ name: 'apiBase', field: 'apiBase', description: 'Platform address (default https://app.genara.io, or GENARA_API_BASE).' }],
        options: [
          { name: 'pat', kind: 'maybe', value: 'token', description: 'Use a personal access token (genara_pat_...). Without a value, read GENARA_PAT or ask.' },
          { name: 'password', kind: 'bool', description: 'Sign in with e-mail and password (GENARA_EMAIL, GENARA_PASSWORD, or ask).' },
          { name: 'logout', kind: 'bool', description: 'Remove the stored login.' },
        ],
        examples: ['genara login', 'genara login --pat genara_pat_abc...', 'GENARA_PAT=genara_pat_abc... genara link --list --json', 'genara login --logout'],
        exits: [`${EXIT.notLoggedIn}  the token was rejected`, `${EXIT.network}  the platform is unreachable`],
      },
    },
    {
      run: runLinkCommand,
      spec: {
        name: 'link',
        summary: 'bind this directory to a platform project',
        description: 'Without a project it lists your projects and lets you pick one with the arrow keys (terminal only). With a slug or id it binds directly.',
        positionals: [
          { name: 'project', field: 'projectId', description: 'Project slug or id.' },
          { name: 'service', field: 'serviceIds', list: true, description: 'Limit the sync to these service ids.' },
        ],
        options: [{ name: 'list', kind: 'bool', description: 'List the projects and stop; nothing is bound.' }],
        examples: ['genara link', 'genara link --list --json', 'genara link shop', 'genara link shop svc-1 svc-2'],
        exits: [`${EXIT.usage}  no project given and no terminal to ask in`, `${EXIT.notLoggedIn}  not signed in`, `${EXIT.network}  the platform is unreachable`],
      },
    },
    {
      run: runRun,
      spec: {
        name: 'run',
        summary: 'pull the current render of the linked project once',
        description:
          'Fetches what changed since the last run and writes it into this directory. Your own edits are kept; clashes become .rej files. Code files are formatted with the Prettier or Biome a package.json declares and installed. A "format" list in .genara/project.json names your own formatter per glob, such as {"files": "**/*.py", "command": ["ruff", "format", "-"]}: it reads stdin and prints the result. It runs only once you allow it here, or with --yes.',
        positionals: [],
        options: [],
        examples: ['genara run', 'genara run --json', 'genara run --yes'],
        exits: [`${EXIT.notLoggedIn}  not signed in`, `${EXIT.conflict}  a .rej file was written`, `${EXIT.network}  the platform is unreachable`],
      },
    },
    {
      run: runWatch,
      spec: {
        name: 'watch',
        summary: 'keep pulling while the specification changes',
        description: 'Runs once, then again at every change on the platform, until you press ctrl-c. With --json it prints one JSON line per pull.',
        positionals: [],
        options: [],
        examples: ['genara watch'],
        exits: [`${EXIT.notLoggedIn}  not signed in`],
      },
    },
    {
      run: runPublish,
      spec: {
        name: 'publish',
        summary: 'push a plugin catalog into the registry',
        description: 'Builds every plugin folder in the catalog and publishes the versions the registry does not have yet.',
        positionals: [{ name: 'catalogDir', field: 'catalogDir', description: 'Catalog directory (default plugins).' }],
        options: [],
        examples: ['genara publish', 'genara publish ./plugins --json'],
        exits: [`${EXIT.notLoggedIn}  not signed in`, `${EXIT.network}  the registry is unreachable`],
      },
    },
  ],
};

if (import.meta.main) await runExtension(extension, process.argv.slice(2));
