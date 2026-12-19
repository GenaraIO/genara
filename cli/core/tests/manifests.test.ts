import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { listWords, type Extension } from '../../../packages/cli-kit/src/extension';
import { CATALOG } from '../src/catalog';

// The words a package declares are the executables npm installs, the core's catalog, and what the extension answers:
// all three must agree, or `genara <word>` finds nothing or the wrong program.

const CLI = path.resolve(import.meta.dir, '..', '..');
const readManifest = (dir: string) => JSON.parse(readFileSync(path.join(CLI, dir, 'package.json'), 'utf8')) as { name: string; bin: Record<string, string>; genara: { summary: string; commands: string[] } };

const EXTENSIONS: Record<string, () => Promise<{ extension: Extension }>> = {
  cloud: () => import('../../cloud/src/main'),
  serve: () => import('../../serve/src/main'),
  plugin: () => import('../../plugin/src/main'),
  'edit-local': () => import('../../edit-local/src/main'),
  'edit-cloud': () => import('../../edit-cloud/src/main'),
};

for (const [dir, load] of Object.entries(EXTENSIONS)) {
  test(`${dir}: package.json, bins, catalog and the extension name the same words`, async () => {
    const manifest = readManifest(dir);
    const { extension } = await load();

    expect(extension.package).toBe(manifest.name);
    expect(extension.summary).toBe(manifest.genara.summary);
    expect(listWords(extension).sort()).toEqual([...manifest.genara.commands].sort());
    expect(Object.keys(manifest.bin).sort()).toEqual(manifest.genara.commands.map((word) => `genara-${word}`).sort());
    const entry = CATALOG.find((candidate) => candidate.package === manifest.name);
    expect(entry).toBeDefined();
    expect(entry!.summary).toBe(manifest.genara.summary);
    expect([...entry!.words].sort()).toEqual([...manifest.genara.commands].sort());
  });
}

test('no word belongs to two extensions', () => {
  const words = CATALOG.flatMap((entry) => entry.words);
  expect(new Set(words).size).toBe(words.length);
  expect(words).not.toContain('help');
  expect(words).not.toContain('extension');
});
