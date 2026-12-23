import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'genara-host-imports-'));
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

const { loadBundle, pinHostImports } = await import('../src/plugins/sources');

const buildBundle = (source: string) => ({ formatVersion: 4 as const, entry: 'dist/plugin.js', files: { 'dist/plugin.js': Buffer.from(source, 'utf8').toString('base64') } });
const readBundleSource = (bundle: { files: Record<string, string> }) => Buffer.from(bundle.files['dist/plugin.js']!, 'base64').toString('utf8');

describe('pinHostImports', () => {
  it('points the host packages and their subpaths at the installed files, as file URLs', () => {
    const bundle = buildBundle(
      'import { a } from "@genara-io/plugin-sdk";\nimport { b } from \'@genara-io/plugin-sdk/runtime\';\nconst c = await import("@genara-io/model");',
    );
    const text = readBundleSource(pinHostImports(bundle, nodeModules));
    expect(text).toContain(`file://${path.join(nodeModules, '@genara-io/plugin-sdk/index.js')}`);
    expect(text).toContain(`file://${path.join(nodeModules, '@genara-io/plugin-sdk/runtime.js')}`);
    expect(text).toContain(`file://${path.join(nodeModules, '@genara-io/model/index.js')}`);
  });

  it('keeps a specifier it cannot resolve, and packages that are not the host\'s', () => {
    const bundle = buildBundle('import { a } from "@genara-io/plugin-sdk/missing";\nimport { b } from "@acme/other";');
    const text = readBundleSource(pinHostImports(bundle, path.join(root, 'empty')));
    expect(text).toContain('from "@genara-io/plugin-sdk/missing"');
    expect(text).toContain('from "@acme/other"');
  });

  it('leaves files that are not JavaScript untouched', () => {
    const files = { 'dist/plugin.js': buildBundle('export {};').files['dist/plugin.js']!, 'dist/data.json': Buffer.from('"@genara-io/plugin-sdk"', 'utf8').toString('base64') };
    expect(pinHostImports({ formatVersion: 4, entry: 'dist/plugin.js', files }, nodeModules).files['dist/data.json']).toBe(files['dist/data.json']);
  });
});

describe('loadBundle', () => {
  it('imports a bundle whose host packages live only in the given node_modules', async () => {
    const bundle = buildBundle(
      [
        'import { sdkName } from "@genara-io/plugin-sdk";',
        'import { runtimeName } from "@genara-io/plugin-sdk/runtime";',
        'import { specName } from "@genara-io/model";',
        'export default { apply: async () => [sdkName, runtimeName, specName].join(",") };',
      ].join('\n'),
    );
    const loaded = await loadBundle({ id: 'acme/plugin' } as never, bundle, nodeModules);
    expect(await (loaded.module.apply as unknown as () => Promise<string>)()).toBe('new-sdk,new-runtime,new-spec');
  });
});
