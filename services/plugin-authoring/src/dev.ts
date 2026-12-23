import { existsSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { SPEC_SNAPSHOT_PATH } from '@genara-io/engine';
import { CliError } from '../../../packages/core/src/errors';
import { findProjectRoot } from '../../../packages/core/src/config';
import { scanLocalPath } from '../../../packages/core/src/plugins/sources';
import { WARN_PREFIX } from '../../../packages/core/src/plugins/plugin-warnings';
import { formatWarnings, type DevRenderResult } from '../../../packages/core/src/sync/render';
import { startPreview, type PreviewServer } from './preview/server';
import { regenerateManifest } from './preview/watch';

/** What `genara plugin dev` works with: every path resolved where the user stands. */
export type DevSetup = { dirs: string[]; spec: string; out: string; port: number };

/** The specification of the project of this folder, as its last pull or render left it. */
export function findProjectSpec(cwd: string): string | null {
  const root = findProjectRoot(cwd);
  const file = root ? path.join(root, SPEC_SNAPSHOT_PATH) : null;
  return file && existsSync(file) ? file : null;
}

/** The plugin folders (default .), the spec (default the project's), the output folder (default ./out), each resolved. */
export function resolveDevSetup(cwd: string, input: { dirs?: string[]; spec?: string; out?: string; port?: string | number }): DevSetup {
  const spec = input.spec ? path.resolve(cwd, input.spec) : findProjectSpec(cwd);
  if (!spec) throw new CliError('usage', 'plugin dev needs a specification, and this folder belongs to no project that has one', 'Name a spec file with `--spec <file>`, or run it in a project folder after `genara pull`.');
  const dirs = (input.dirs?.length ? input.dirs : ['.']).map((dir) => path.resolve(cwd, dir));
  return { dirs, spec, out: path.resolve(cwd, input.out ?? 'out'), port: Number(input.port ?? 4000) };
}

/** A path as the user would type it: relative inside the working directory, absolute outside it. */
export const showPath = (file: string, cwd = process.cwd()): string => {
  const relative = path.relative(cwd, file);
  return relative === '' ? '.' : relative.startsWith('..') || path.isAbsolute(relative) ? file : relative;
};

/** The lines of one render: what the plugins said, the files that are new, changed or removed, then the count. */
export function formatDevResult(result: DevRenderResult & { warnings: NonNullable<DevRenderResult['warnings']> }, out: string): string[] {
  // A plugin's warning shows once, as a warning; its other log lines follow under its name.
  const logs = Object.entries(result.logs).flatMap(([id, log]) => log.filter((line) => !line.startsWith(WARN_PREFIX)).map((line) => `${id}: ${line}`));
  const lines = [...formatWarnings(result.warnings), ...result.messages, ...logs];
  for (const error of result.errors) lines.push(`error: ${error}`);
  if (!result.ok) return lines;
  for (const file of result.created) lines.push(`  new       ${file}`);
  for (const file of result.changed) lines.push(`  changed   ${file}`);
  for (const file of result.removed) lines.push(`  removed   ${file}`);
  const touched = result.created.length + result.changed.length + result.removed.length;
  lines.push(`${touched || 'nothing'} changed, ${result.files} file(s) in ${showPath(out)}`);
  return lines;
}

const IGNORED = /(^|[\\/])(node_modules|dist|\.git)([\\/]|$)/;

/**
 * Calls onChange once per burst of edits in the plugin folders or to the spec file. The output folder is left out, even
 * when it lies inside a plugin folder (./out of the plugin itself), or every render would start the next one.
 */
export function watchDevInputs(setup: Pick<DevSetup, 'dirs' | 'spec' | 'out'>, onChange: () => void, debounceMs = 150): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fire = (): void => {
    clearTimeout(timer);
    timer = setTimeout(onChange, debounceMs);
  };
  const inOut = (file: string): boolean => file === setup.out || file.startsWith(`${setup.out}${path.sep}`);
  const watchers: FSWatcher[] = setup.dirs.map((dir) =>
    watch(dir, { recursive: true }, (_event, file) => {
      if (!file || IGNORED.test(file) || inOut(path.join(dir, file))) return;
      fire();
    }),
  );
  // An editor saves by replacing the file: the folder is watched, for the spec's name.
  const specDir = path.dirname(setup.spec);
  watchers.push(watch(specDir, (_event, file) => file === path.basename(setup.spec) && fire()));
  return () => {
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}

/** The preview page for the first declarative plugin of the folders (one with a modelDeclaration); the others lend it their types. */
export function startDeclarativePreview(dirs: string[], port: number): { preview: PreviewServer; dir: string; skipped: string[] } | null {
  const declarative = dirs.flatMap((dir) => scanLocalPath(dir)).filter((source) => source.manifest.contributes?.modelDeclaration);
  const first = declarative[0];
  if (!first) return null;
  const others = dirs.flatMap((dir) => scanLocalPath(dir)).map((source) => source.location).filter((location) => location !== first.location);
  return { preview: startPreview({ dir: first.location, others, port }), dir: first.location, skipped: declarative.slice(1).map((source) => source.manifest.id) };
}

/** A manifest kept as code is rebuilt before each render, in every plugin of the folders. */
export async function regenerateManifests(dirs: string[]): Promise<void> {
  for (const source of dirs.flatMap((dir) => scanLocalPath(dir))) await regenerateManifest(source.location);
}
