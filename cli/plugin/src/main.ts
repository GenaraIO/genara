import { CliError, EXIT } from '../../../packages/core/src/errors';
import { formatSyncResult, formatWarnings, putWarningsFirst, renderCommand, syncRenderCommand } from '../../../packages/core/src/sync/render';
import { runExtension, type Extension } from '../../../packages/cli-kit/src/extension';
import { askYesNo, readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isJson, isYes, printOutput, type Flags } from '../../../packages/cli-kit/src/output';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { runServeCommand } from '../../../packages/cli-kit/src/serve-link';
import { pluginPackCommand, pluginTrustCommand } from './archive';
import { pluginDevCommand } from './dev';

// Plugin authoring offline: preview, pack and trust a plugin, render a specification file with plugins.

async function runPluginDev(flags: Flags): Promise<void> {
  if (!process.versions.bun) throw new CliError('usage', 'plugin dev runs under bun only', 'Install bun and run `bunx @genara-io/cli-plugin plugin dev`.');
  const port = Number(readFlag(flags, 'port') ?? 4000);
  const preview = pluginDevCommand(process.cwd(), readFlag(flags, 'dir') ?? '.', { with: readList(flags, 'with') ?? [], port });
  console.log(`preview: ${preview.url} (ctrl-c to stop)`);
  await new Promise<void>((resolve) => {
    process.once('SIGINT', () => {
      preview.stop();
      resolve();
    });
  });
}

async function runPluginPack(flags: Flags): Promise<void> {
  const result = await pluginPackCommand(readFlag(flags, 'dir') ?? '.', readFlag(flags, 'out'));
  printOutput(flags, result, [`packed ${result.id}@${result.version} as ${result.pin} -> ${result.file}`]);
}

async function runPluginTrust(flags: Flags): Promise<void> {
  const file = readFlag(flags, 'archive');
  if (!file) throw new CliError('usage', 'plugin trust needs an archive file', 'Run `genara plugin trust <archive>`.');
  const assumeYes = isYes(flags);
  const result = await pluginTrustCommand(file, async (summary) => {
    if (assumeYes) return true;
    if (isJson(flags)) throw new CliError('usage', 'plugin trust cannot ask a question under --json', 'Review the archive first, then pass --yes.');
    console.log(`${summary.id}@${summary.version} by ${summary.vendor}, ${summary.pin}`);
    console.log(`  writes: ${summary.ownedPaths.join(', ') || 'nothing declared'}`);
    console.log('  the program runs on this machine with your rights and is not reviewed by Genara');
    return askYesNo('Trust this plugin? [y/N] ');
  });
  printOutput(flags, result, [result.trusted ? (result.alreadyTrusted ? `${result.id}@${result.version} is already trusted (${result.pin})` : 'trusted') : 'not trusted']);
  if (!result.trusted) throw new CliError('declined', 'plugin not trusted');
}

/** The words of `genara serve render-project` for a render with --project, the global flags carried over. */
export function buildProjectRenderWords(flags: Flags): string[] {
  const words = ['render-project', '--project', String(flags.project)];
  if (flags.plan === true) words.push('--plan');
  const plugins = readFlag(flags, 'plugins');
  if (plugins) words.push('--plugins', plugins);
  for (const archive of readList(flags, 'archive') ?? []) words.push('--archive', archive);
  const services = readList(flags, 'services');
  if (services && services.length > 0) words.push('--services', services.join(','));
  for (const name of ['json', 'quiet', 'no-color', 'yes']) if (flags[name] === true) words.push(`--${name}`);
  return words;
}

async function runRender(flags: Flags): Promise<void> {
  const archives = readList(flags, 'archive');
  const services = readList(flags, 'services');
  // A local project lives in the database of the serve extension; it renders there, with this terminal.
  if (readFlag(flags, 'project')) {
    const code = await runServeCommand(buildProjectRenderWords(flags));
    if (code !== 0) process.exitCode = code;
    return;
  }
  const spec = readFlag(flags, 'spec');
  const into = readFlag(flags, 'into');
  const out = readFlag(flags, 'out');
  if (!spec || (!into && !out)) throw new CliError('usage', 'render needs --project <slug>, or --spec <file> with --out <empty dir> or --into <folder>', 'See `genara render --help`.');
  const options = { spec, plugins: readFlag(flags, 'plugins'), archives, services };
  if (into) {
    const result = putWarningsFirst(await syncRenderCommand({ ...options, into }));
    printOutput(flags, result, [...formatWarnings(result.warnings), ...formatSyncResult(result)]);
    if (!result.ok) throw buildRenderError(result);
    return;
  }
  const result = putWarningsFirst(await renderCommand({ ...options, out: out! }));
  printOutput(flags, result, [
    ...formatWarnings(result.warnings),
    ...result.messages,
    ...Object.entries(result.logs).flatMap(([id, log]) => log.map((line) => `${id}: ${line}`)),
    ...result.errors.map((error) => `error: ${error}`),
    `rendered ${result.files} file(s) into ${out}`,
  ]);
  if (!result.ok) throw buildRenderError(result);
}

export const extension: Extension = {
  package: '@genara-io/cli-plugin',
  summary: 'plugin authoring: preview, pack and trust plugins, render a spec file offline',
  commands: [
    {
      run: runRender,
      spec: {
        name: 'render',
        summary: 'render a project or a spec file with plugins, offline',
        description: 'With --spec it renders a specification file into --out (empty) or --into (existing). With --project it renders a local project into its folder; that needs the serve extension.',
        positionals: [],
        options: [
          { name: 'project', kind: 'string', value: 'slug|id', description: 'Local project to render into its folder (needs the serve extension).' },
          { name: 'plan', kind: 'bool', description: 'With --project: show what would change and write nothing.' },
          { name: 'spec', kind: 'string', value: 'file', description: 'Specification as JSON.' },
          { name: 'out', kind: 'string', value: 'dir', description: 'Empty directory to write into (with --spec).' },
          { name: 'into', kind: 'string', value: 'dir', description: 'Existing folder to update, keeping your edits (with --spec).' },
          { name: 'plugins', kind: 'string', value: 'dir', description: 'Directory with one folder per plugin.' },
          { name: 'archive', kind: 'list', value: 'file', description: 'Plugin archive that replaces the plugin of the same id. Repeatable.' },
          { name: 'services', kind: 'list', value: 'ids', description: 'Limit the render to these service ids (comma-separated or repeated).' },
        ],
        examples: ['genara render --spec spec.json --plugins ./plugins --out ./out', 'genara render --spec spec.json --into .', 'genara render --project shop --plan --json'],
        exits: [`${EXIT.conflict}  a merge left a .rej file`],
      },
    },
    {
      run: runPluginDev,
      spec: {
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
    },
    {
      run: runPluginPack,
      spec: {
        name: 'plugin pack',
        summary: 'build a plugin directory into one archive file',
        description: 'Writes manifest, program and checksum into one .genara-plugin.json file.',
        positionals: [{ name: 'dir', field: 'dir', description: 'Plugin directory (default .).' }],
        options: [{ name: 'out', kind: 'string', value: 'file', description: 'Archive file (default <id>-<version>.genara-plugin.json).' }],
        examples: ['genara plugin pack ./my-plugin', 'genara plugin pack ./my-plugin --out my.genara-plugin.json --json'],
      },
    },
    {
      run: runPluginTrust,
      spec: {
        name: 'plugin trust',
        summary: 'review a plugin archive and trust it',
        description: 'Shows what the archive is and asks for trust. Without trust, render refuses to run it. The program runs with your rights.',
        positionals: [{ name: 'archive', field: 'archive', required: true, description: 'Plugin archive file.' }],
        options: [],
        examples: ['genara plugin trust my.genara-plugin.json', 'genara plugin trust my.genara-plugin.json --yes --json'],
        exits: [`${EXIT.usage}  no terminal to ask in and no --yes`, `${EXIT.error}  you declined`],
      },
    },
  ],
};

if (import.meta.main) await runExtension(extension, process.argv.slice(2));
