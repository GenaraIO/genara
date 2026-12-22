import { CliError, EXIT, isNetworkText } from '../../../packages/core/src/errors';
import { findProjectRoot, readProjectState } from '../../../packages/core/src/config';
import { formatSyncResult, formatWarnings, putWarningsFirst, renderCommand, syncRenderCommand } from '../../../packages/core/src/sync/render';
import { readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isJson, printOutput, type Flags } from '../../../packages/cli-kit/src/output';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { openLocalApi, runStudioCommand, type ResourceLink } from '../../../packages/cli-kit/src/studio-link';
import { collectLocalPlugins, type LocalPlugins } from '../../../packages/core/src/plugins/sources';
import { pluginDevCommand } from './dev';
import { publishCommand, type PublishResult } from './publish';
import { buildRegistryAuth, readOidcToken } from '../../../packages/core/src/plugins/registry';
import { findExtensions, type FoundExtension } from '../../../packages/cli-kit/src/discovery';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { hasTerminal } from '../../../packages/cli-kit/src/prompt';

// Plugin authoring offline: preview a plugin, render a specification file with plugins.

export async function runPluginDev(flags: Flags): Promise<void> {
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

/** The words of `genara studio render-project` for a render with --project, the global flags carried over. */
export function buildProjectRenderWords(flags: Flags, project = String(flags.project)): string[] {
  const words = ['render-project', '--project', project];
  if (flags.plan === true) words.push('--plan');
  const plugins = readFlag(flags, 'plugins');
  if (plugins) words.push('--plugins', plugins);
  const services = readList(flags, 'services');
  if (services && services.length > 0) words.push('--services', services.join(','));
  for (const name of ['json', 'quiet', 'no-color', 'yes']) if (flags[name] === true) words.push(`--${name}`);
  return words;
}

/**
 * The local project of the folder (or one above it, as git finds its repository), for a render without --project or --spec.
 * A platform project renders on the platform: its folder is refused with the command that pulls it.
 */
export function readFolderProject(cwd = process.cwd()): string | null {
  const root = findProjectRoot(cwd);
  const state = root ? readProjectState(root) : null;
  if (!state) return null;
  if (state.backend === 'local') return state.projectId;
  throw new CliError('usage', 'this folder belongs to a platform project, and genara render renders local ones', 'Pull the platform render with `genara run`, or render a spec file with `--spec <file> --into .`.');
}

/** The plugin folders registered in the local database, read through local-workspace; without it there are none. */
export async function readStudioPlugins(extensions: Map<string, FoundExtension> = findExtensions(), open: (studio: FoundExtension) => ResourceLink = openLocalApi): Promise<LocalPlugins> {
  const none = (unavailable: string): LocalPlugins => ({ sources: [], folders: [], unavailable });
  const studio = extensions.get('studio');
  if (!studio) return none('local-workspace is not installed (genara extension install local-workspace)');
  const link = open(studio);
  try {
    const answer = await link.call({ method: 'GET', segments: ['plugin', 'local'] });
    if (answer.status !== 200 || !Array.isArray(answer.body)) return none(`the local plugin list answered ${answer.status}`);
    return collectLocalPlugins(answer.body as { id: string; path: string }[]);
  } catch (error) {
    return none(error instanceof Error ? error.message : String(error));
  } finally {
    link.close();
  }
}

export async function runRender(flags: Flags): Promise<void> {
  const services = readList(flags, 'services');
  const spec = readFlag(flags, 'spec');
  // A local project lives in the database of local-workspace; it renders there, with this terminal.
  const project = readFlag(flags, 'project') ?? (spec ? null : readFolderProject());
  if (project) {
    const code = await runStudioCommand(buildProjectRenderWords(flags, project));
    if (code !== 0) process.exitCode = code;
    return;
  }
  const into = readFlag(flags, 'into');
  const out = readFlag(flags, 'out');
  if (!spec || (!into && !out)) throw new CliError('usage', 'render needs a project: run it in a project folder, pass --project <slug>, or --spec <file> with --out <empty dir> or --into <folder>', 'Create a project here with `genara init`; see `genara render --help`.');
  // Without --plugins the spec's plugins come from the local database, as for --project, then from the registry.
  const options = { spec, plugins: readFlag(flags, 'plugins'), services, localPlugins: () => readStudioPlugins() };
  if (into) {
    const result = putWarningsFirst(await syncRenderCommand({ ...options, into }));
    printOutput(flags, result, [...formatWarnings(result.warnings), ...formatSyncResult(result)]);
    if (!result.ok) throw buildRenderError(result, { quiet: flags.quiet === true });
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
  if (!result.ok) throw buildRenderError(result, { quiet: flags.quiet === true });
}

/** Signs in before an upload: a token wins; else a terminal signs in with the browser through `genara login`. */
export async function ensureRegistryLogin(flags: Flags, deps: { hasAuth?: () => boolean; interactive?: boolean; login?: () => Promise<number> } = {}): Promise<void> {
  if ((deps.hasAuth ?? (() => readOidcToken() !== null || Object.keys(buildRegistryAuth()).length > 0))()) return;
  const interactive = deps.interactive ?? (hasTerminal() && !isJson(flags));
  if (!interactive) throw new CliError('not_logged_in', 'publishing needs a login', 'Run `genara login` first, pass `--pat <token>`, or set GENARA_REGISTRY_TOKEN or GENARA_OIDC_TOKEN.');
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
  if (attempt === 'unauthorized' && !process.env.GENARA_REGISTRY_TOKEN && !readOidcToken() && hasTerminal() && !isJson(flags)) {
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
