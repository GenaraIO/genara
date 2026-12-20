import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CliError } from '../../../packages/core/src/errors';
import { runInherited } from '../../../packages/cli-kit/src/child';
import { CATALOG, findByName } from './catalog';

// `genara extension install|uninstall|upgrade`: the extensions are npm packages installed globally beside the core,
// with the package manager the core came with, so their executables land on the same PATH.

export type PackageManager = 'npm' | 'bun';

/** bun when the core runs from bun's global folder, else npm; GENARA_PACKAGE_MANAGER overrides both. */
export function detectPackageManager(own = fileURLToPath(import.meta.url), env: NodeJS.ProcessEnv = process.env): PackageManager {
  const forced = env.GENARA_PACKAGE_MANAGER;
  if (forced === 'npm' || forced === 'bun') return forced;
  let file = own;
  try {
    file = realpathSync(own);
  } catch {
    // The path as given still tells npm from bun.
  }
  return /[\\/]\.bun[\\/]install[\\/]global[\\/]/.test(file) ? 'bun' : 'npm';
}

/**
 * The npm packages for the names the user typed: a short name of the catalog (`local-workspace`), a catalog package, or any other
 * package that brings `genara-<word>` executables. A version stays attached: `local-workspace@0.2.0`.
 */
export function resolvePackages(names: string[]): string[] {
  if (names.length === 0) throw new CliError('usage', 'name the extensions to install', `One of: ${CATALOG.map((entry) => entry.name).join(', ')}; or an npm package.`);
  return names.map((name) => {
    const at = name.lastIndexOf('@');
    const [bare, version] = at > 0 ? [name.slice(0, at), name.slice(at + 1)] : [name, undefined];
    const entry = findByName(bare);
    if (!entry && !bare.includes('/') && !bare.startsWith('genara-')) throw new CliError('usage', `no extension called ${bare}`, `One of: ${CATALOG.map((candidate) => candidate.name).join(', ')}; or an npm package such as @scope/genara-thing.`);
    const pkg = entry?.package ?? bare;
    return version ? `${pkg}@${version}` : pkg;
  });
}

export type InstallAction = 'install' | 'uninstall' | 'upgrade';

// The verbs of each package manager: remove, then add.
const VERBS: Record<PackageManager, [string, string]> = { npm: ['uninstall', 'install'], bun: ['remove', 'add'] };

/** The command line of the package manager for one action; upgrade asks for @latest unless a version is named. */
export function buildInstallCommand(action: InstallAction, packages: string[], manager: PackageManager): string[] {
  const [remove, add] = VERBS[manager];
  const named = action === 'upgrade' ? packages.map((pkg) => (pkg.lastIndexOf('@') > 0 ? pkg : `${pkg}@latest`)) : packages;
  return [manager, action === 'uninstall' ? remove : add, '-g', ...named];
}

export type Runner = (command: string[]) => Promise<number>;

/** Runs the package manager with this terminal; its output is the progress the user sees. */
export const runCommand: Runner = (command) =>
  runInherited(command).catch((error: Error) => {
    throw new CliError('error', `${command[0]} could not be started: ${error.message}`, `Install ${command[0]}, or set GENARA_PACKAGE_MANAGER to npm or bun.`);
  });

export async function changeExtensions(action: InstallAction, packages: string[], options: { manager?: PackageManager; run?: Runner } = {}): Promise<void> {
  const command = buildInstallCommand(action, packages, options.manager ?? detectPackageManager());
  const code = await (options.run ?? runCommand)(command);
  if (code !== 0) throw new CliError('error', `${command.join(' ')} failed with exit code ${code}`, 'See its output above.');
}
