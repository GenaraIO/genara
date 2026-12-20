import { CliError, EXIT, isNetworkText } from '../../../packages/core/src/errors';
import { formatSyncResult, formatWarnings, putWarningsFirst, renderCommand, syncRenderCommand } from '../../../packages/core/src/sync/render';
import { askYesNo, readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isJson, isYes, printOutput, type Flags } from '../../../packages/cli-kit/src/output';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { runServeCommand } from '../../../packages/cli-kit/src/serve-link';
import { pluginPackCommand, pluginTrustCommand } from './archive';
import { pluginDevCommand } from './dev';
import { publishCommand } from './publish';

// Plugin authoring offline: preview, pack and trust a plugin, render a specification file with plugins.

export async function runPluginDev(flags: Flags): Promise<void> {
  if (!process.versions.bun) throw new CliError('usage', 'plugin dev runs under bun only', 'Install bun and run `bunx @genara-io/plugin-authoring plugin dev`.');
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

export async function runPluginPack(flags: Flags): Promise<void> {
  const result = await pluginPackCommand(readFlag(flags, 'dir') ?? '.', readFlag(flags, 'out'));
  printOutput(flags, result, [`packed ${result.id}@${result.version} as ${result.pin} -> ${result.file}`]);
}

export async function runPluginTrust(flags: Flags): Promise<void> {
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

export async function runRender(flags: Flags): Promise<void> {
  const archives = readList(flags, 'archive');
  const services = readList(flags, 'services');
  // A local project lives in the database of local-workspace; it renders there, with this terminal.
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

export async function runPublish(flags: Flags): Promise<void> {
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
