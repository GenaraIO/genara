import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CliError } from '../../../packages/core/src/errors';

// The built web app is the Next standalone output of frontend/: server.js under frontend/, beside it at the top the
// node_modules it traced and the databases/ folder with the migrations. GENARA_APP_DIR names that top folder.
const SERVER_IN_APP = path.join('frontend', 'server.js');

/** The web app inside this extension's npm package: app/ beside dist/. A checkout has none. */
export const findPackagedApp = (own = fileURLToPath(import.meta.url)): string => path.resolve(path.dirname(own), '..', 'app');

/** The web app's server.js: under GENARA_APP_DIR or in this package; null in a checkout, where `next dev` serves. */
export function findBuiltServer(appDirs = [process.env.GENARA_APP_DIR, findPackagedApp()]): string | null {
  const built = appDirs.filter((dir): dir is string => Boolean(dir)).map((dir) => path.join(dir, SERVER_IN_APP));
  return built.find((file) => existsSync(file)) ?? null;
}

/** The top folder of the built web app a server.js belongs to: what GENARA_APP_DIR names. */
export const findAppDir = (server: string): string => path.dirname(path.dirname(server));

/** The node that runs this program, or `node` on the PATH when bun runs it. */
export const findNodeBinary = (): string => (process.versions.bun ? 'node' : process.execPath);

/** Points the database at the migrations of the built web app, when there is one; a checkout finds them itself. */
export function useBuiltApp(): void {
  const server = findBuiltServer();
  if (server) process.env.GENARA_APP_DIR ??= findAppDir(server);
}

// The Next standalone build requires some packages under hashed aliases in frontend/.next/node_modules, and npm never
// packs a node_modules folder: the build lists them in externals.json, and every start links them to the installed packages.
type ExternalLink = { alias: string; package: string };

// The package folder by name, the way node walks node_modules upward; require.resolve would stop at an "exports" map.
function findPackageDir(from: string, name: string): string {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (path.dirname(dir) === dir) throw new CliError('error', `the web app needs the package ${name}, which is not installed`, 'Reinstall it: genara extension install local-workspace');
  }
}

/** Links the hashed externals of the shipped web app; a no-op where the build lists none or the links exist. */
export function linkExternals(appDir: string): void {
  const manifest = path.join(appDir, 'externals.json');
  if (!existsSync(manifest)) return;
  for (const link of JSON.parse(readFileSync(manifest, 'utf8')) as ExternalLink[]) {
    const file = path.join(appDir, 'frontend', '.next', 'node_modules', link.alias);
    if (existsSync(file)) continue;
    mkdirSync(path.dirname(file), { recursive: true });
    symlinkSync(findPackageDir(appDir, link.package), file, process.platform === 'win32' ? 'junction' : 'dir');
  }
}
