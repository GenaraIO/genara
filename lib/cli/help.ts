import { GLOBAL_OPTIONS, type CommandSpec, type OptionSpec } from './args';
import { EXIT } from './errors';

const PROJECT_FOLDER_NOTE = 'The folder is created under the current directory unless --folder is given.';

export const COMMAND_SPECS: CommandSpec[] = [
  {
    name: 'mcp',
    summary: 'start the MCP server on stdio, for an editor or agent',
    description:
      'The same tools as the web app at /api/mcp, spoken over stdin and stdout. Put {"command":"genara","args":["mcp"]} into the MCP settings of Claude Code, Cursor or any other client. Installed from npm it starts the studio for the session; GENARA_STUDIO_URL points it at a studio that already runs.',
    positionals: [],
    options: [],
    examples: ['genara mcp', 'GENARA_STUDIO_URL=http://127.0.0.1:3000 genara mcp'],
  },
  {
    name: 'tool',
    summary: 'list and call the tools of the MCP server from the shell',
    description:
      'Every tool of `genara mcp` as a command. `tool list` names them, `tool <name> --help` shows the fields, `tool <name> --field value` calls one. A list or object field takes JSON; --input takes the whole argument object as JSON or @file. Installed from npm it talks to the studio; GENARA_STUDIO_URL points it at a studio that already runs.',
    positionals: [{ name: 'name', field: 'tool', description: 'Tool name, or `list`.' }],
    options: [{ name: 'input', kind: 'string', value: 'json|@file', description: 'The arguments as one JSON object, or @file with it; --field options override its fields.' }],
    examples: [
      'genara tool list',
      'genara tool create_service --help',
      'genara tool list_services --projectId shop',
      "genara tool create_service --projectId shop --services '[{\"name\":\"orders\"}]'",
      'genara tool create_data_type --input @orders.json --json',
    ],
    exits: [`${EXIT.error}  the tool refused the call (its message says why)`],
    passthrough: true,
  },
  {
    name: 'serve',
    summary: 'start the web app on this machine',
    description: 'Starts the Genara web app. It listens on 127.0.0.1 only unless --host says otherwise.',
    positionals: [],
    options: [
      { name: 'port', kind: 'string', value: 'n', description: 'Port to listen on (default 3000, or PORT).' },
      { name: 'host', kind: 'string', value: 'address', description: 'Address to listen on (default 127.0.0.1, or HOST).' },
    ],
    examples: ['genara serve', 'genara serve --port 4000'],
  },
  {
    name: 'init',
    summary: 'create a local project and its folder',
    description: `Creates a project in the local database and a folder with its pointer file. ${PROJECT_FOLDER_NOTE}`,
    positionals: [{ name: 'name', field: 'name', description: 'Project name (default new-project).' }],
    options: [
      { name: 'name', kind: 'string', value: 'name', description: 'Same as the argument.' },
      { name: 'folder', kind: 'string', value: 'dir', description: 'Folder for the project (default: the name).' },
    ],
    examples: ['genara init shop', 'genara init shop --folder ~/work/shop --json'],
  },
  {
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
  {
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
  {
    name: 'run',
    summary: 'pull the current render of the linked project once',
    description: 'Fetches what changed since the last run and writes it into this directory. Your own edits are kept; clashes become .rej files. Code files are formatted with the Prettier or Biome a package.json declares and installed. A "format" list in .genara/project.json names your own formatter per glob, such as {"files": "**/*.py", "command": ["ruff", "format", "-"]}: it reads stdin and prints the result. It runs only once you allow it here, or with --yes.',
    positionals: [],
    options: [],
    examples: ['genara run', 'genara run --json', 'genara run --yes'],
    exits: [`${EXIT.notLoggedIn}  not signed in`, `${EXIT.conflict}  a .rej file was written`, `${EXIT.network}  the platform is unreachable`],
  },
  {
    name: 'watch',
    summary: 'keep pulling while the specification changes',
    description: 'Runs once, then again at every change on the platform, until you press ctrl-c. With --json it prints one JSON line per pull.',
    positionals: [],
    options: [],
    examples: ['genara watch'],
    exits: [`${EXIT.notLoggedIn}  not signed in`],
  },
  {
    name: 'render',
    summary: 'render a project or a spec file with plugins, offline',
    description: 'With --project it renders a local project into its folder. With --spec it renders a specification file into --out (empty) or --into (existing).',
    positionals: [],
    options: [
      { name: 'project', kind: 'string', value: 'slug|id', description: 'Local project to render into its folder.' },
      { name: 'plan', kind: 'bool', description: 'With --project: show what would change and write nothing.' },
      { name: 'spec', kind: 'string', value: 'file', description: 'Specification as JSON.' },
      { name: 'out', kind: 'string', value: 'dir', description: 'Empty directory to write into (with --spec).' },
      { name: 'into', kind: 'string', value: 'dir', description: 'Existing folder to update, keeping your edits (with --spec).' },
      { name: 'plugins', kind: 'string', value: 'dir', description: 'Directory with one folder per plugin.' },
      { name: 'archive', kind: 'list', value: 'file', description: 'Plugin archive that replaces the plugin of the same id. Repeatable.' },
      { name: 'services', kind: 'list', value: 'ids', description: 'Limit the render to these service ids (comma-separated or repeated).' },
    ],
    examples: ['genara render --project shop', 'genara render --project shop --plan --json', 'genara render --spec spec.json --plugins ./plugins --out ./out'],
    exits: [`${EXIT.conflict}  a merge left a .rej file`],
  },
  {
    name: 'publish',
    summary: 'push a plugin catalog into the registry',
    description: 'Builds every plugin folder in the catalog and publishes the versions the registry does not have yet.',
    positionals: [{ name: 'catalogDir', field: 'catalogDir', description: 'Catalog directory (default plugins).' }],
    options: [],
    examples: ['genara publish', 'genara publish ./plugins --json'],
    exits: [`${EXIT.notLoggedIn}  not signed in`, `${EXIT.network}  the registry is unreachable`],
  },
  {
    name: 'plugin dev',
    summary: 'live preview of a declarative plugin',
    description: 'Serves a preview page for the plugin and reloads it when files change. Stop with ctrl-c.',
    positionals: [{ name: 'dir', field: 'dir', description: 'Plugin directory (default .).' }],
    options: [
      { name: 'with', kind: 'list', value: 'dir', description: 'Another plugin that contributes types. Repeatable.' },
      { name: 'port', kind: 'string', value: 'n', description: 'Port for the preview (default 4000).' },
    ],
    examples: ['genara plugin dev', 'genara plugin dev ./my-plugin --with ../base --port 4321'],
  },
  {
    name: 'plugin pack',
    summary: 'build a plugin directory into one archive file',
    description: 'Writes manifest, program and checksum into one .genara-plugin.json file.',
    positionals: [{ name: 'dir', field: 'dir', description: 'Plugin directory (default .).' }],
    options: [{ name: 'out', kind: 'string', value: 'file', description: 'Archive file (default <id>-<version>.genara-plugin.json).' }],
    examples: ['genara plugin pack ./my-plugin', 'genara plugin pack ./my-plugin --out my.genara-plugin.json --json'],
  },
  {
    name: 'plugin trust',
    summary: 'review a plugin archive and trust it',
    description: 'Shows what the archive is and asks for trust. Without trust, render refuses to run it. The program runs with your rights.',
    positionals: [{ name: 'archive', field: 'archive', required: true, description: 'Plugin archive file.' }],
    options: [],
    examples: ['genara plugin trust my.genara-plugin.json', 'genara plugin trust my.genara-plugin.json --yes --json'],
    exits: [`${EXIT.usage}  no terminal to ask in and no --yes`, `${EXIT.error}  you declined`],
  },
];

const EXIT_ROWS: [number, string][] = [
  [EXIT.ok, 'success'],
  [EXIT.error, 'general error'],
  [EXIT.usage, 'wrong usage: unknown command or option, missing argument, or a question without a terminal'],
  [EXIT.notLoggedIn, 'not signed in'],
  [EXIT.conflict, 'conflict: a .rej file was written'],
  [EXIT.network, 'network or registry unreachable'],
];

const formatOptionLine = (option: OptionSpec): string => {
  const value = option.kind === 'bool' ? '' : option.kind === 'maybe' ? ` [${option.value ?? 'value'}]` : ` <${option.value ?? 'value'}>`;
  return `  --${option.name}${value}`.padEnd(26) + option.description;
};

/** The list of all commands, global options and exit codes. */
export function formatOverview(names: string[]): string {
  const summaries = new Map(COMMAND_SPECS.map((spec) => [spec.name, spec.summary]));
  return [
    'genara: Genara OSS command line',
    '',
    'Usage: genara <command> [arguments] [options]',
    '',
    'Commands:',
    ...names.map((name) => `  ${name.padEnd(14)}${summaries.get(name) ?? ''}`.trimEnd()),
    '  help          show this list, or `help <command>`',
    '',
    'Global options:',
    ...GLOBAL_OPTIONS.map(formatOptionLine),
    '',
    'Exit codes:',
    ...EXIT_ROWS.map(([code, text]) => `  ${code}  ${text}`),
    '',
    'Run `genara <command> --help` for options and examples. Full guide: docs/CLI.md.',
  ].join('\n');
}

/** Help for one command: purpose, usage, every option, examples, exit codes. */
export function formatCommandHelp(spec: CommandSpec): string {
  const usage = [`genara ${spec.name}`, ...spec.positionals.map((slot) => (slot.required ? `<${slot.name}>` : `[${slot.name}${slot.list ? '...' : ''}]`)), '[options]'].join(' ');
  return [
    `genara ${spec.name}: ${spec.summary}`,
    '',
    spec.description,
    '',
    `Usage: ${usage}`,
    ...(spec.positionals.length > 0 ? ['', 'Arguments:', ...spec.positionals.map((slot) => `  ${slot.name}`.padEnd(26) + slot.description)] : []),
    '',
    'Options:',
    ...spec.options.map(formatOptionLine),
    ...GLOBAL_OPTIONS.map(formatOptionLine),
    '',
    'Examples:',
    ...spec.examples.map((example) => `  ${example}`),
    '',
    'Exit codes:',
    `  ${EXIT.ok}  success`,
    ...(spec.exits ?? []).map((line) => `  ${line}`),
    `  ${EXIT.error}  any other error (see the message and hint)`,
  ].join('\n');
}

/** Help text for a topic: null is the overview; an unknown topic is undefined. */
export function formatHelp(topic: string | null, names: string[]): string | undefined {
  if (topic === null) return formatOverview(names);
  const spec = COMMAND_SPECS.find((entry) => entry.name === topic);
  return spec ? formatCommandHelp(spec) : undefined;
}
