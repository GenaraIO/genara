import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { LoadedPlugin } from '../kernel/apply';
import type { PluginModule } from '@genara-io/plugin-sdk';
import type { PluginManifestV2 } from '@genara-io/plugin-sdk';

/** Format 4: the built program plus the files it reads at runtime, base64 per relative path. */
export type ProgramBundle = {
  formatVersion: 4;
  entry: string;
  files: Record<string, string>;
};

export type LoadBundleOptions = {
  /** Where bundles are unpacked; must be writable (the deployed root filesystem is read-only). */
  runRoot?: string;
  /** The node_modules that bare imports such as the SDK resolve through. */
  nodeModules?: string;
  /** false when the caller linked node_modules already: under node --permission only a fully privileged process may symlink. */
  linkNodeModules?: boolean;
};

export const PLUGIN_RUN_DIR = '.plugin-run';

// Unpacks a program bundle and imports its entry; the directory stays, apply() reads its files later.
export async function loadPluginFromBundle(
  manifest: PluginManifestV2,
  bundle: ProgramBundle,
  options: LoadBundleOptions = {},
): Promise<LoadedPlugin> {
  const runRoot = options.runRoot ?? path.join(tmpdir(), PLUGIN_RUN_DIR);
  mkdirSync(runRoot, { recursive: true });
  if (options.linkNodeModules !== false) linkNodeModules(runRoot, options.nodeModules);
  const root = mkdtempSync(path.join(runRoot, 'plugin-'));

  for (const [relative, base64] of Object.entries(bundle.files)) {
    if (relative.startsWith('/') || relative.includes('..')) {
      throw new Error(`${manifest.id}: bundle path escapes its root: ${relative}`);
    }
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(base64, 'base64'));
  }

  const imported = (await import(/* turbopackIgnore: true */ pathToFileURL(path.join(root, bundle.entry)).href)) as {
    default?: PluginModule;
    apply?: PluginModule['apply'];
  };
  const module = imported.default ?? (imported.apply ? { apply: imported.apply } : undefined);
  if (!module || typeof module.apply !== 'function') {
    throw new Error(`${manifest.id}: bundle entry exports no apply()`);
  }
  return { manifest, module };
}

// A temp dir has no node_modules to resolve bare imports; the link points back to a real one.
export function linkNodeModules(runRoot: string, nodeModules: string = path.join(process.cwd(), 'node_modules')): void {
  mkdirSync(runRoot, { recursive: true });
  try {
    symlinkSync(nodeModules, path.join(runRoot, 'node_modules'), 'junction');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}
