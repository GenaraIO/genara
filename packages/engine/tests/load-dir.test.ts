import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadPluginDir, loadPluginsFrom } from '../src/runtime/index';

const scratch = mkdtempSync(path.join(tmpdir(), 'sdk-load-dir-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const manifest = (id: string) => ({
  manifestVersion: 2,
  id,
  version: '1.0.0',
  displayName: id,
  description: 'fixture',
  vendor: 'genara',
  engines: { genara: '^1.0.0' },
  target: 'project',
  main: 'dist/plugin.js',
});

function pluginDir(root: string, name: string, program: string | null, json: unknown = manifest(`example/${name}`)): string {
  const dir = path.join(root, name);
  mkdirSync(path.join(dir, 'dist'), { recursive: true });
  writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify(json));
  if (program !== null) writeFileSync(path.join(dir, 'dist/plugin.js'), program);
  return dir;
}

describe('loadPluginDir', () => {
  it('loads a default export and a named apply', async () => {
    const root = path.join(scratch, 'ok');
    const a = await loadPluginDir(pluginDir(root, 'a', 'export default { apply() { return "a"; } };'));
    const b = await loadPluginDir(pluginDir(root, 'b', 'export function apply() { return "b"; }'));
    expect([a.manifest.id, await a.module.apply({} as never), b.manifest.id, await b.module.apply({} as never)]).toEqual([
      'example/a',
      'a',
      'example/b',
      'b',
    ]);
  });

  it('names what is wrong: manifest, missing program, no apply', async () => {
    const root = path.join(scratch, 'bad');
    await expect(loadPluginDir(pluginDir(root, 'm', 'export {}', { id: 'nope' }))).rejects.toThrow('plugin.json');
    await expect(loadPluginDir(pluginDir(root, 'p', null))).rejects.toThrow('dist/plugin.js does not exist');
    await expect(loadPluginDir(pluginDir(root, 'x', 'export const y = 1;'))).rejects.toThrow('exports no apply()');
  });
});

describe('loadPluginsFrom', () => {
  it('loads every plugin directory in name order and skips the rest', async () => {
    const root = path.join(scratch, 'many');
    pluginDir(root, 'zz', 'export function apply() {}');
    pluginDir(root, 'aa', 'export function apply() {}');
    mkdirSync(path.join(root, 'node_modules'), { recursive: true });
    writeFileSync(path.join(root, 'README.md'), '');
    const plugins = await loadPluginsFrom(root);
    for (const plugin of plugins) await plugin.module.apply({} as never);
    expect(plugins.map((plugin) => plugin.manifest.id)).toEqual(['example/aa', 'example/zz']);
  });
});
