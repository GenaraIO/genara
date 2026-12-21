import { CliError, EXIT, isNetworkText } from '../../../packages/core/src/errors';
import { formatSyncResult, formatWarnings, putWarningsFirst, renderCommand, syncRenderCommand } from '../../../packages/core/src/sync/render';
import { askYesNo, readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isJson, isYes, printOutput, type Flags } from '../../../packages/cli-kit/src/output';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { runStudioCommand } from '../../../packages/cli-kit/src/studio-link';
import { pluginPackCommand, pluginTrustCommand } from './archive';
import { pluginDevCommand } from './dev';
import { publishCommand, type PublishResult } from './publish';
import { buildRegistryAuth } from '../../../packages/core/src/plugins/registry';
import { findBunBinary } from '../../../packages/core/src/plugins/sources';
import { findExtensions } from '../../../packages/cli-kit/src/discovery';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { hasTerminal } from '../../../packages/cli-kit/src/prompt';

// Plugin authoring offline: preview, pack and trust a plugin, render a specification file with plugins.

export async function runPluginDev(flags: Flags): Promise<void> {
  // The preview serves with bun: under node the same command starts again in bun, when there is one.
  if (!process.versions.bun) {
    const bun = findBunBinary();
    if (!bun) throw new CliError('usage', 'plugin dev needs bun, and there is none', 'Install bun (https://bun.sh) or name it in GENARA_BUN.');
    process.exitCode = await runInherited([bun, process.argv[1]!, ...process.argv.slice(2)], { forwardSignals: true });
    return;
  }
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

/** The words of `genara studio render-project` for a render with --project, the global flags carried over. */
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
    const code = await runStudioCommand(buildProjectRenderWords(flags));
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

/** Signs in before an upload: a token wins; else a terminal signs in with the browser through `genara login`. */
export async function ensureRegistryLogin(flags: Flags, deps: { hasAuth?: () => boolean; interactive?: boolean; login?: () => Promise<number> } = {}): Promise<void> {
  if ((deps.hasAuth ?? (() => Object.keys(buildRegistryAuth()).length > 0))()) return;
  const interactive = deps.interactive ?? (hasTerminal() && !isJson(flags));
  if (!interactive) throw new CliError('not_logged_in', 'publishing needs a login', 'Run `genara login` first, pass `--pat <token>`, or set GENARA_REGISTRY_TOKEN.');
  console.error('Not signed in: genara login opens the browser first.');
  const code = await (deps.login ?? runLogin)();
  if (code !== 0) throw new CliError('not_logged_in', 'genara login did not finish, nothing was published', 'Run `genara login` on its own, or pass `--pat <token>`.');
}

/** `genara login` of render-sync, with this terminal: the browser login and its question stay the user's. */
function runLogin(): Promise<number> {
  const login = findExtensions().get('login');
  if (!login) throw new CliError('usage', 'publishing needs a login, and genara login comes with render-sync', 'Install it with `genara extension install render-sync`, or pass `--pat <token>`.');
  return runInherited(login.command, { forwardSignals: true });
}

// A session can run out: the registry then answers 401, for the catalog read as for an upload.
const UNAUTHORIZED = / answered 401 /;
const isUnauthorized = (failed: string[]): boolean => failed.some((line) => UNAUTHORIZED.test(line));

/** One publish run; a 401 on the catalog read comes back as a refused run instead of an error. */
async function attemptPublish(flags: Flags): Promise<PublishResult | 'unauthorized'> {
  try {
    const result = await publishCommand(readFlag(flags, 'dir') ?? '.', { scan: flags.scan === true });
    return isUnauthorized(result.failed) ? 'unauthorized' : result;
  } catch (error) {
    if (error instanceof Error && UNAUTHORIZED.test(error.message)) return 'unauthorized';
    throw error;
  }
}

// A registry refusal reads short: the registry once, a list of allowed values as its count, one problem of many.
export function shortenReason(reason: string): string {
  const problems = reason.split('; ');
  const first = problems[0]!
    .replace(/^Registry \S+ answered (\d+) for \/publish: /, 'the registry answered $1: ')
    .replace(/answered 409: ERR_ARTIFACT_VERSION_EXISTS\.?/, 'answered 409: this version is in the catalog with other content; raise the version')
    .replace(/expected one of ((?:"[^"]*"\|?)+)/g, (_match, list: string) => `expected one of ${list.split('|').length} names`);
  return problems.length > 1 ? `${first} (and ${problems.length - 1} more)` : first;
}

/** What publish did, short: what went up, what failed or was refused and why, the rest as a count; --json has it all. */
export function formatPublishResult(result: PublishResult): string[] {
  const row = (label: string, entry: string): string => {
    const at = entry.indexOf(': ');
    return `  ${label.padEnd(10)}${at < 0 ? entry : `${entry.slice(0, at)}: ${shortenReason(entry.slice(at + 2))}`}`;
  };
  const counts = [result.unchanged.length > 0 ? `${result.unchanged.length} unchanged` : '', result.skipped.length > 0 ? `${result.skipped.length} skipped` : ''].filter(Boolean);
  const nothing = result.published.length === 0 && result.failed.length === 0;
  return [
    ...result.published.map((entry) => `  published ${entry}`),
    ...result.failed.map((entry) => row('failed', entry)),
    ...result.skipped.map((entry) => row('skipped', entry)),
    nothing ? `nothing to publish: ${result.unchanged.length} plugin(s) are in ${result.registry ?? 'the registry'} already` : [...counts, `registry ${result.registry ?? 'none'}`, '--json lists every plugin'].join('; '),
  ];
}

export async function runPublish(flags: Flags): Promise<void> {
  const pat = readFlag(flags, 'pat');
  // For this run only; the registry client reads it before any login.
  if (pat) process.env.GENARA_REGISTRY_TOKEN = pat;
  await ensureRegistryLogin(flags);
  let attempt = await attemptPublish(flags);
  // With a session that ran out, a terminal signs in again once; a token is the caller's to fix.
  if (attempt === 'unauthorized' && !process.env.GENARA_REGISTRY_TOKEN && hasTerminal() && !isJson(flags)) {
    await ensureRegistryLogin(flags, { hasAuth: () => false });
    attempt = await attemptPublish(flags);
  }
  if (attempt === 'unauthorized') throw new CliError('not_logged_in', 'the registry refused the login', 'Run `genara login` again, or pass `--pat <token>` of an account that may publish these plugins.');
  const result = attempt;
  printOutput(flags, result, formatPublishResult(result));
  if (!result.ok) {
    const unreachable = result.failed.some(isNetworkText);
    throw new CliError(unreachable ? 'network' : 'publish_failed', `${result.failed.length} plugin(s) did not publish`, unreachable ? 'Check GENARA_REGISTRY_URL and the connection.' : 'See the failed lines above for each reason.');
  }
}
