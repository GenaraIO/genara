import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { satisfies } from '../packages/plugin-sdk/src/semver';
import { CatalogStandIn, formatRef, readBodies, readLiveRegistry, serveCatalog, type Manifest } from './catalog-registry';

// Tries every new plugin with the genara people have, the one on npm, before the catalog gets it:
//   bun scripts/check-catalog.ts <dir of scripts/build-catalog.ts> [--held <file>] [--cli <folder with node_modules>]
// Each plugin is installed into the project of scripts/catalog-project.yaml and rendered. A plugin that does not work is
// held back: its file leaves the folder, and the held file gets a line "<plugin folder> <id>@<version>: <reason>".
// Exit 0 also with plugins held back, the caller goes red after the others are out; exit 1 when the check itself failed.

const CLI_PACKAGES = ['cli', 'render-sync', 'local-workspace', 'model-editor'].map((name) => `@genara-io/${name}@latest`);
const NETWORK_EXIT_CODE = 5;
const COMMAND_TIMEOUT = 180_000;

// What a plugin asks a person to decide before it renders the project.
const PLUGIN_OPTIONS: Record<string, Record<string, unknown>> = {
  'genara/docker-compose': { acknowledgeDowngrade: true },
};

/** Renders a project with the newest version on offer of one plugin; null when it worked, else what genara said. */
export type TryPlugin = (id: string) => Promise<string | null>;
/** The plugins to hold back, id to reason. */
export type Held = Map<string, string>;

// "genara/nestjs@0.25.1: " at the start of a line: the plugin genara could not load, as opposed to one whose render failed.
const BROKEN_PLUGIN = /^([a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)+)@(\d+\.\d+\.\d+): /m;

export function findBrokenPlugin(message: string): Pick<Manifest, 'id' | 'version'> | null {
  const match = BROKEN_PLUGIN.exec(message);
  return match ? { id: match[1]!, version: match[2]! } : null;
}

const listRanges = (manifest: Manifest): [string, string][] => Object.entries({ ...manifest.extends, ...manifest.dependencies });

/**
 * A new plugin the live version of a held one refuses: together they rendered until now, and would not any more.
 * So it waits for the held one.
 */
export function findWaiting(added: Manifest[], held: Held, readLive: (id: string) => Manifest | undefined): Held {
  const waiting: Held = new Map();
  for (const manifest of added) {
    const before = readLive(manifest.id);
    if (!before || held.has(manifest.id)) continue;
    for (const heldId of held.keys()) {
      const live = readLive(heldId);
      const range = live && listRanges(live).find(([id]) => id === manifest.id)?.[1];
      if (range && satisfies(before.version, range) && !satisfies(manifest.version, range)) {
        waiting.set(manifest.id, `waits for ${heldId}, which is held back: ${heldId}@${live.version} in the catalog takes ${manifest.id} ${range} only`);
      }
    }
  }
  return waiting;
}

/** Tries every new plugin and holds back the ones that fail, until what is left works together with what is live. */
export async function checkPlugins(catalog: CatalogStandIn, tryPlugin: TryPlugin): Promise<Held> {
  const added = catalog.listNew();
  const held: Held = new Map();
  const passed = new Set<string>();
  const readManifest = (id: string): Manifest | undefined => added.find((manifest) => manifest.id === id) ?? catalog.readLiveManifest(id);
  const needs = (id: string, wanted: string, seen = new Set<string>()): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    return Object.keys(readManifest(id)?.dependencies ?? {}).some((other) => other === wanted || needs(other, wanted, seen));
  };
  const hold = (id: string, reason: string): void => {
    held.set(id, reason);
    catalog.withhold(formatRef(readManifest(id)!));
    // What passed with this version is tried again without it.
    for (const other of passed) if (other === id || needs(other, id)) passed.delete(other);
  };
  for (;;) {
    const next = added.find(({ id }) => !held.has(id) && !passed.has(id));
    if (!next) {
      const waiting = findWaiting(added, held, (id) => catalog.readLiveManifest(id));
      if (waiting.size === 0) return held;
      for (const [id, reason] of waiting) hold(id, reason);
      continue;
    }
    const failure = await tryPlugin(next.id);
    if (failure === null) {
      passed.add(next.id);
      continue;
    }
    // A broken plugin it depends on is not its fault: that one goes, and this one is tried with the version before.
    const broken = findBrokenPlugin(failure);
    const row = broken && broken.id !== next.id ? await catalog.pickRow(broken.id) : null;
    if (!broken || row?.version !== broken.version) hold(next.id, failure);
    else if (added.some((manifest) => formatRef(manifest) === formatRef(broken))) hold(broken.id, failure);
    else {
      console.log(`${formatRef(broken)} is in the catalog and does not work either: trying with the version before`);
      catalog.withhold(formatRef(broken));
    }
  }
}

type Finished = { code: number; stdout: string; stderr: string };

async function runCommand(command: string[], cwd: string, env: Record<string, string>): Promise<Finished> {
  const child = Bun.spawn(command, { cwd, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', timeout: COMMAND_TIMEOUT });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, stdout, stderr };
}

/** What a genara command with --json said about its failure. */
export function readFailure({ code, stderr }: Pick<Finished, 'code' | 'stderr'>): string {
  const line = stderr.trim().split('\n').findLast((entry) => entry.startsWith('{"error"'));
  if (line) return (JSON.parse(line) as { error: { message: string } }).error.message;
  return stderr.trim().slice(-2000) || `genara ended with exit code ${code} and said nothing`;
}

/** The installed genara in a home of its own: nothing of this machine's genara is read, and no variable of the job reaches it. */
async function prepareProject(root: string, cliDir: string, registry: string): Promise<TryPlugin> {
  const work = path.join(root, 'work');
  const template = path.join(root, 'template');
  const project = path.join(work, 'project');
  const home = path.join(root, 'home');
  mkdirSync(home, { recursive: true });
  mkdirSync(work);
  const env = {
    PATH: `${path.join(cliDir, 'node_modules', '.bin')}${path.delimiter}${process.env.PATH ?? ''}`,
    HOME: home,
    GENARA_HOME: path.join(home, '.genara'),
    GENARA_DATA_DIR: path.join(work, 'data'),
    GENARA_REGISTRY_URL: registry,
    BROWSER: 'none',
    NO_COLOR: '1',
  };
  const runGenara = async (args: string[], cwd = project): Promise<Finished> => {
    const finished = await runCommand(['genara', ...args, '--json', '--yes'], cwd, env);
    if (finished.code === NETWORK_EXIT_CODE) throw new Error(`the registry could not be read: ${readFailure(finished)}`);
    return finished;
  };
  for (const [args, cwd] of [
    [['init', 'compatibility', '--folder', project], root],
    [['model', 'apply', path.join(import.meta.dir, 'catalog-project.yaml')], project],
  ] as const) {
    const finished = await runGenara([...args], cwd);
    if (finished.code !== 0) throw new Error(`genara ${args[0]} failed, before any plugin: ${readFailure(finished)}`);
  }
  cpSync(work, template, { recursive: true });

  return async (id) => {
    // Restored to the same path: the local database knows the project by its folder.
    rmSync(work, { recursive: true, force: true });
    cpSync(template, work, { recursive: true });
    const options = PLUGIN_OPTIONS[id];
    for (const args of [['install', id, ...(options ? ['--config', JSON.stringify(options)] : [])], ['pull']]) {
      const finished = await runGenara(args);
      if (finished.code !== 0) return readFailure(finished);
    }
    return null;
  };
}

/** The genara of npm with the extensions a local project needs, in a folder of its own. */
async function installCli(root: string): Promise<string> {
  const dir = path.join(root, 'cli');
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
  const env = { PATH: process.env.PATH ?? '', HOME: path.join(root, 'npm-home') };
  const { code, stderr } = await runCommand(['npm', 'install', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org', ...CLI_PACKAGES], dir, env);
  if (code !== 0) throw new Error(`npm could not install ${CLI_PACKAGES.join(' ')}: ${stderr.trim().slice(-2000)}`);
  return dir;
}

async function readCliVersion(cliDir: string): Promise<string> {
  return ((await Bun.file(path.join(cliDir, 'node_modules', '@genara-io', 'cli', 'package.json')).json()) as { version: string }).version;
}

/** One line per held plugin; the reason keeps no line break, so a line is always one plugin. */
export function formatHeldLine(folder: string, manifest: Manifest, reason: string): string {
  const ref = formatRef(manifest);
  const lines = reason.split('\n').map((line) => line.trim()).filter(Boolean);
  return `${folder} ${ref}: ${lines.map((line) => (line.startsWith(`${ref}: `) ? line.slice(ref.length + 2) : line)).join(' | ')}`;
}

function readOption(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at < 0 ? undefined : args.splice(at, 2)[1];
}

async function main(args: string[]): Promise<void> {
  const heldFile = readOption(args, '--held');
  const givenCli = readOption(args, '--cli');
  const [dir] = args;
  if (!dir || args.length > 1) throw new Error('usage: bun scripts/check-catalog.ts <dir of build-catalog.ts> [--held <file>] [--cli <folder with node_modules>]');
  if (heldFile) writeFileSync(heldFile, '');
  const bodies = readBodies(dir);
  const catalog = await CatalogStandIn.open(readLiveRegistry(process.env.REGISTRY ?? 'https://registry.genara.io'), [...bodies.values()]);
  const added = catalog.listNew();
  if (added.length === 0) return console.log('no plugin has a new version, nothing to check');

  const root = mkdtempSync(path.join(tmpdir(), 'genara-check-catalog-'));
  const server = serveCatalog(catalog);
  try {
    const cliDir = givenCli ? path.resolve(givenCli) : await installCli(root);
    const cliVersion = await readCliVersion(cliDir);
    console.log(`@genara-io/cli ${cliVersion} tries ${added.map(formatRef).join(', ')}`);
    const held = await checkPlugins(catalog, await prepareProject(root, cliDir, server.url));
    const lines: string[] = [];
    for (const [folder, { manifest }] of bodies) {
      const reason = held.get(manifest.id);
      if (reason !== undefined) {
        lines.push(formatHeldLine(folder, manifest, reason));
        rmSync(path.join(dir, `${folder}.json`));
      } else if (added.includes(manifest)) console.log(`ok ${formatRef(manifest)}`);
    }
    for (const line of lines) console.log(`held back: ${line}`);
    if (lines.length > 0) console.log(`These plugins need a newer genara than ${cliVersion}, or are broken. Release the command line on npm, then run this again.`);
    if (heldFile) writeFileSync(heldFile, lines.map((line) => `${line}\n`).join(''));
  } finally {
    server.stop();
    rmSync(root, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
