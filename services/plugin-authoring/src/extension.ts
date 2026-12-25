import { CliError, EXIT, isNetworkText } from '../../../packages/core/src/errors';
import { putWarningsFirst, renderDevCommand } from '../../../packages/core/src/sync/render';
import { readFlag, readList } from '../../../packages/cli-kit/src/flags';
import { isJson, printOutput, writeLine, type Flags } from '../../../packages/cli-kit/src/output';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { openLocalApi, type ResourceLink } from '../../../packages/cli-kit/src/studio-link';
import { collectLocalPlugins, type LocalPlugins } from '../../../packages/core/src/plugins/sources';
import { formatDevResult, regenerateManifests, resolveDevSetup, showPath, startDeclarativePreview, watchDevInputs } from './dev';
import { publishCommand, type PublishResult } from './publish';
import { buildRegistryAuth, readOidcToken } from '../../../packages/core/src/plugins/registry';
import { findExtensions, type FoundExtension } from '../../../packages/cli-kit/src/discovery';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { hasTerminal } from '../../../packages/cli-kit/src/prompt';

// Plugin authoring offline: render a specification with the plugins in development, again on every change.

/**
 * `genara plugin dev`: renders the spec with the plugins of the folders into --out, then again on every change to them or
 * to the spec; a declarative plugin also gets its preview page. --once renders once and ends with the render's exit code.
 */
export async function runPluginDev(flags: Flags): Promise<void> {
  const setup = resolveDevSetup(process.cwd(), { dirs: readList(flags, 'dirs'), spec: readFlag(flags, 'spec'), out: readFlag(flags, 'out'), port: readFlag(flags, 'port') });
  const render = async () => {
    await regenerateManifests(setup.dirs);
    return putWarningsFirst(await renderDevCommand({ spec: setup.spec, dirs: setup.dirs, out: setup.out, localPlugins: () => readStudioPlugins() }));
  };
  if (flags.once === true) {
    const result = await render();
    printOutput(flags, result, formatDevResult(result, setup.out));
    if (!result.ok) throw buildRenderError(result, { quiet: flags.quiet === true });
    return;
  }
  // One render at a time: a change that arrives meanwhile queues exactly one more.
  let running: Promise<void> = Promise.resolve();
  let queued = false;
  const again = (): void => {
    if (queued) return;
    queued = true;
    running = running.then(async () => {
      queued = false;
      const result = await render().catch((error: unknown) => ({ failed: error instanceof Error ? error.message : String(error) }));
      if ('failed' in result) {
        if (isJson(flags)) writeLine(JSON.stringify({ event: 'render', ok: false, errors: [result.failed] }));
        else console.error(`${formatClock()} error: ${result.failed}`);
        return;
      }
      if (isJson(flags)) return writeLine(JSON.stringify({ event: 'render', ...result }));
      console.log(`${formatClock()} render`);
      for (const line of formatDevResult(result, setup.out)) console.log(line);
    });
  };
  const shown = startDeclarativePreview(setup.dirs, setup.port);
  if (!isJson(flags)) {
    console.log(`rendering ${showPath(setup.spec)} into ${showPath(setup.out)} on every change — ctrl-c to stop`);
    if (shown) console.log(`preview of ${showPath(shown.dir)}: ${shown.preview.url}${shown.skipped.length ? ` (one page; not shown: ${shown.skipped.join(', ')})` : ''}`);
  }
  again();
  const stopWatching = watchDevInputs(setup, again);
  await new Promise<void>((resolve) => process.once('SIGINT', () => resolve()));
  stopWatching();
  shown?.preview.stop();
  await running;
}

/** Local wall-clock time as HH:MM:SS, so a long session shows when each render ran. */
const formatClock = (date: Date = new Date()): string => [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, '0')).join(':');

/** The plugin folders registered in the local database, read through local-workspace; without it there are none. */
export async function readStudioPlugins(extensions: Map<string, FoundExtension> = findExtensions(), open: (studio: FoundExtension) => ResourceLink = openLocalApi): Promise<LocalPlugins> {
  const none = (unavailable: string): LocalPlugins => ({ sources: [], folders: [], unavailable });
  const studio = extensions.get('studio');
  if (!studio) return none('local-workspace is not installed (genara extension install local-workspace)');
  const link = open(studio);
  try {
    const answer = await link.call({ method: 'GET', segments: ['local', 'plugins'] });
    if (answer.status !== 200 || !Array.isArray(answer.body)) return none(`the local plugin list answered ${answer.status}`);
    return collectLocalPlugins(answer.body as { id: string; path: string }[]);
  } catch (error) {
    return none(error instanceof Error ? error.message : String(error));
  } finally {
    link.close();
  }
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
