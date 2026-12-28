import { afterEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineManifest } from '../src/manifest';
import {
  loadManifestSource,
  manifestFileInSync,
  renderManifestJson,
  runManifestCli,
  writeManifestFile,
} from '../src/manifest-file';
import { assertManifestInSync } from '../src/manifest-file';

const sdk = path.resolve(import.meta.dir, '../src/manifest.ts');

const source = {
  manifestVersion: 2 as const,
  id: 'genara/hello',
  version: '1.0.0',
  displayName: 'Hello',
  description: 'A test plugin.',
  vendor: 'Genara',
  engines: { genara: '^2.0.0' },
  main: 'src/apply.ts',
  appliesTo: ['service' as const],
};

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

// Each plugin gets its own directory, so a fresh import never hits a cached module.
const plugin = (body: string): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sdk-manifest-'));
  roots.push(dir);
  mkdirSync(path.join(dir, 'src'));
  writeFileSync(path.join(dir, 'src', 'manifest.ts'), body);
  return dir;
};

const typed = (manifest: object) =>
  plugin(`import { defineManifest } from ${JSON.stringify(sdk)};\nexport default defineManifest(${JSON.stringify(manifest)});\n`);

describe('defineManifest', () => {
  it('returns the input unchanged, defaults not filled in', () => {
    const manifest = defineManifest(source);
    expect(manifest).toBe(source);
    expect(manifest).not.toHaveProperty('dependencies');
  });

  it('throws the parser errors, named after the plugin', () => {
    expect(() => defineManifest({ ...source, version: '1.0' })).toThrow('genara/hello: version');
    expect(() => defineManifest({ ...source, id: '' })).toThrow(/^manifest: id/);
  });
});

describe('plugin.json from src/manifest.ts', () => {
  it('writes what the author wrote, and reports it in sync', async () => {
    const dir = typed(source);
    expect(await writeManifestFile(dir)).toBe(path.join(dir, 'plugin.json'));
    expect(readFileSync(path.join(dir, 'plugin.json'), 'utf8')).toBe(renderManifestJson(source));
    expect(await manifestFileInSync(dir)).toBe(true);
    await assertManifestInSync(dir);
  });

  it('calls a missing or edited plugin.json stale', async () => {
    const dir = typed(source);
    expect(await manifestFileInSync(dir)).toBe(false);
    writeFileSync(path.join(dir, 'plugin.json'), renderManifestJson({ ...source, version: '0.9.0' }));
    await expect(assertManifestInSync(dir)).rejects.toThrow('is stale — run `bun run manifest`');
  });

  it('says what is missing when there is no source or no default export', async () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'sdk-manifest-'));
    roots.push(empty);
    await expect(loadManifestSource(empty)).rejects.toThrow(
      `${path.join('src', 'manifest.ts')} not found`,
    );
    await expect(loadManifestSource(plugin('export const manifest = {};\n'))).rejects.toThrow(
      'export default defineManifest',
    );
  });

  it('refuses an invalid manifest on load', async () => {
    await expect(loadManifestSource(typed({ ...source, main: '../evil.js' }))).rejects.toThrow('main:');
  });
});

describe('runManifestCli', () => {
  const run = async (argv: string[]) => {
    const lines: string[] = [];
    const code = await runManifestCli(argv, (line) => void lines.push(line));
    return { code, lines };
  };

  it('writes by default, checks with --check', async () => {
    const dir = typed(source);
    expect(await run([dir, '--check'])).toEqual({ code: 1, lines: ['plugin.json is stale — run `bun run manifest`'] });
    expect(await run([dir])).toEqual({ code: 0, lines: [`wrote ${path.join(dir, 'plugin.json')}`] });
    expect(await run(['--check', dir])).toEqual({ code: 0, lines: ['plugin.json is up to date'] });
  });

  it('turns every failure into exit code 1 with the reason', async () => {
    const { code, lines } = await run([typed({ ...source, version: 'x' })]);
    expect(code).toBe(1);
    expect(lines[0]).toContain('version');
  });

  it('defaults to the working directory', async () => {
    const dir = typed(source);
    const previous = process.cwd();
    process.chdir(dir);
    try {
      expect((await run([])).code).toBe(0);
    } finally {
      process.chdir(previous);
    }
    expect(await manifestFileInSync(dir)).toBe(true);
  });
});
