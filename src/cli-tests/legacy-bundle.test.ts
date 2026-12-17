import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'genara-legacy-'));
const nodeModules = path.join(root, 'node_modules');
const previousHome = process.env.GENARA_HOME;

const writePackage = (name: string, files: Record<string, string>, manifest: Record<string, unknown>) => {
  const dir = path.join(nodeModules, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, ...manifest }));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
};

beforeAll(() => {
  process.env.GENARA_HOME = path.join(root, 'home');
  writePackage('@genara-io/plugin-sdk', { 'index.js': 'export const sdkName = "new-sdk";', 'runtime.js': 'export const runtimeName = "new-runtime";' }, { type: 'module', main: 'index.js', exports: { '.': './index.js', './runtime': './runtime.js' } });
  writePackage('@genara-io/model', { 'index.js': 'export const specName = "new-spec";' }, { type: 'module', main: 'index.js' });
});

afterAll(() => {
  if (previousHome === undefined) delete process.env.GENARA_HOME;
  else process.env.GENARA_HOME = previousHome;
  rmSync(root, { recursive: true, force: true });
});

const { loadBundle, pinHostImports, renameLegacyHostPackage } = await import('../../lib/plugins/sources');

const buildBundle = (source: string) => ({ formatVersion: 4 as const, entry: 'dist/plugin.js', files: { 'dist/plugin.js': Buffer.from(source, 'utf8').toString('base64') } });
const readBundleSource = (bundle: { files: Record<string, string> }) => Buffer.from(bundle.files['dist/plugin.js']!, 'base64').toString('utf8');

describe('renameLegacyHostPackage', () => {
  it('maps every old SDK name, with or without a subpath', () => {
    expect(renameLegacyHostPackage('@knochengesichters1/plugin-sdk')).toBe('@genara-io/plugin-sdk');
    expect(renameLegacyHostPackage('@knochengesichters1/plugin-sdk/runtime')).toBe('@genara-io/plugin-sdk/runtime');
    expect(renameLegacyHostPackage('@knochengesichters1/project-specification-ts')).toBe('@genara-io/model');
    expect(renameLegacyHostPackage('@genara-io/sdk')).toBe('@genara-io/plugin-sdk');
    expect(renameLegacyHostPackage('@genara-io/sdk/testing')).toBe('@genara-io/plugin-sdk/testing');
    expect(renameLegacyHostPackage('@genara-io/sdk-spec')).toBe('@genara-io/model');
  });

  it('leaves new names, other packages and name prefixes alone', () => {
    expect(renameLegacyHostPackage('@genara-io/plugin-sdk')).toBe('@genara-io/plugin-sdk');
    expect(renameLegacyHostPackage('@knochengesichters1/genarajs')).toBe('@genara-io/genarajs');
    expect(renameLegacyHostPackage('@knochengesichters1/plugin-sdk-compat')).toBe('@knochengesichters1/plugin-sdk-compat');
  });
});

describe('pinHostImports', () => {
  it('points old and new SDK names at the installed new packages, as file URLs', () => {
    const old = buildBundle(
      'import { a } from "@knochengesichters1/plugin-sdk";\nimport { b } from \'@knochengesichters1/plugin-sdk/runtime\';\nconst c = await import("@knochengesichters1/project-specification-ts");\nimport { d } from "@genara-io/plugin-sdk";',
    );
    const text = readBundleSource(pinHostImports(old, nodeModules));
    expect(text).not.toContain('@knochengesichters1');
    expect(text).toContain(`file://${path.join(nodeModules, '@genara-io/plugin-sdk/index.js')}`);
    expect(text).toContain(`file://${path.join(nodeModules, '@genara-io/plugin-sdk/runtime.js')}`);
    expect(text).toContain(`file://${path.join(nodeModules, '@genara-io/model/index.js')}`);
  });

  it('renames an old name to the new one when the package cannot be resolved, and keeps unknown packages', () => {
    const bundle = buildBundle('import { a } from "@knochengesichters1/plugin-sdk/missing";\nimport { b } from "@knochengesichters1/genarajs";\nimport { c } from "@knochengesichters1/other";');
    const text = readBundleSource(pinHostImports(bundle, path.join(root, 'empty')));
    expect(text).toContain('from "@genara-io/plugin-sdk/missing"');
    expect(text).toContain('from "@genara-io/genarajs"');
    expect(text).toContain('from "@knochengesichters1/other"');
  });

  it('leaves files that are not JavaScript untouched', () => {
    const files = { 'dist/plugin.js': buildBundle('export {};').files['dist/plugin.js']!, 'dist/data.json': Buffer.from('"@knochengesichters1/plugin-sdk"', 'utf8').toString('base64') };
    expect(pinHostImports({ formatVersion: 4, entry: 'dist/plugin.js', files }, nodeModules).files['dist/data.json']).toBe(files['dist/data.json']);
  });
});

describe('a bundle built before the rename', () => {
  it('loads against node_modules that only know the new names', async () => {
    const old = buildBundle(
      [
        'import { sdkName } from "@knochengesichters1/plugin-sdk";',
        'import { runtimeName } from "@knochengesichters1/plugin-sdk/runtime";',
        'import { specName } from "@knochengesichters1/project-specification-ts";',
        'export default { apply: async () => [sdkName, runtimeName, specName].join(",") };',
      ].join('\n'),
    );
    const loaded = await loadBundle({ id: 'legacy/plugin' } as never, old, nodeModules);
    expect(await (loaded.module.apply as unknown as () => Promise<string>)()).toBe('new-sdk,new-runtime,new-spec');
  });
});
