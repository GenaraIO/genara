import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { linkNodeModules, loadPluginFromBundle, PLUGIN_RUN_DIR, type ProgramBundle } from '../src/runtime/index';
import type { PluginManifestV2 } from '@genara-io/plugin-sdk';

const manifest = { id: 'example/fixture' } as PluginManifestV2;
const encode = (text: string) => Buffer.from(text).toString('base64');
const program = (entry: string, extra: Record<string, string> = {}): ProgramBundle => ({
  formatVersion: 4,
  entry: 'dist/plugin.js',
  files: { 'dist/plugin.js': encode(entry), ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, encode(v)])) },
});

const scratch = mkdtempSync(path.join(tmpdir(), 'sdk-runtime-'));
// The node_modules that zod resolves from: the package's own, or the workspace root's when dependencies are hoisted.
const nodeModules = path.dirname(path.dirname(Bun.resolveSync('zod/package.json', import.meta.dir)));
const options = { runRoot: path.join(scratch, 'run'), nodeModules };

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('loadPluginFromBundle', () => {
  it('unpacks the files and loads a default-exported module', async () => {
    const loaded = await loadPluginFromBundle(
      manifest,
      program('export default { apply() { return "default"; } };', { 'template.json': '{"a":1}' }),
      options,
    );
    expect(loaded.manifest).toBe(manifest);
    const result: unknown = await loaded.module.apply({} as never);
    expect(result).toBe('default');
    expect(existsSync(path.join(options.runRoot, 'node_modules'))).toBe(true);
  });

  it('accepts a named apply export and a second run beside the first', async () => {
    const loaded = await loadPluginFromBundle(manifest, program('export function apply() { return "named"; }'), options);
    const result: unknown = await loaded.module.apply({} as never);
    expect(result).toBe('named');
  });

  it('refuses an entry without apply()', async () => {
    await expect(loadPluginFromBundle(manifest, program('export const nothing = 1;'), options)).rejects.toThrow(
      'example/fixture: bundle entry exports no apply()',
    );
  });

  it.each(['/etc/passwd', '../outside.js', 'dist/../../outside.js'])('refuses a path that escapes the bundle: %s', async (escaping) => {
    const bundle = program('export default { apply() {} };');
    bundle.files[escaping] = encode('x');
    await expect(loadPluginFromBundle(manifest, bundle, options)).rejects.toThrow('bundle path escapes its root');
  });

  // A NUL byte fails the link for root too; CI runs as root and ignores a read-only directory.
  it('rethrows a link failure other than an existing link', async () => {
    await expect(
      loadPluginFromBundle(manifest, program('export default { apply() {} };'), {
        ...options,
        runRoot: path.join(scratch, 'bad-link'),
        nodeModules: 'node\0modules',
      }),
    ).rejects.toThrow();
  });

  it('defaults to the temp directory and the working directory\'s node_modules', async () => {
    const loaded = await loadPluginFromBundle(manifest, program('export default { apply() { return "defaults"; } };'));
    const result: unknown = await loaded.module.apply({} as never);
    expect(result).toBe('defaults');
    expect(existsSync(path.join(tmpdir(), PLUGIN_RUN_DIR))).toBe(true);
  });

  it('leaves the link to a caller that prepared it, for a child running under node --permission', async () => {
    const runRoot = path.join(scratch, 'prepared');
    linkNodeModules(runRoot, options.nodeModules);
    const loaded = await loadPluginFromBundle(manifest, program('export default { apply() { return "prepared"; } };'), {
      runRoot,
      linkNodeModules: false,
    });
    const result: unknown = await loaded.module.apply({} as never);
    expect(result).toBe('prepared');
  });
});
