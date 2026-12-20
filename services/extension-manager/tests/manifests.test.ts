import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Command } from 'commander';
import { CATALOG } from '../src/catalog';

// The words a package declares are the executables npm installs, the core's catalog, and the commands its rendered program
// answers: all three must agree, or `genara <word>` finds nothing or the wrong program.

const SERVICES = path.resolve(import.meta.dir, '..', '..');
type Manifest = { name: string; bin: Record<string, string>; genara: { package: string; summary: string; commands: string[] } };
const readManifest = (dir: string) => JSON.parse(readFileSync(path.join(SERVICES, dir, 'package.json'), 'utf8')) as Manifest;
const isHidden = (command: Command): boolean => (command as unknown as { _hidden?: boolean })._hidden === true;

for (const dir of ['render-sync', 'local-workspace', 'plugin-authoring', 'model-editor-local', 'model-editor-cloud']) {
  test(`${dir}: package.json, bins, catalog and the program name the same words`, async () => {
    const manifest = readManifest(dir);
    const { buildProgram } = (await import(path.join(SERVICES, dir, 'src', 'program.ts'))) as { buildProgram: () => Command };
    const words = buildProgram().commands.filter((command) => !isHidden(command)).map((command) => command.name());

    expect([...words].sort()).toEqual([...manifest.genara.commands].sort());
    expect(Object.keys(manifest.bin).sort()).toEqual(manifest.genara.commands.map((word) => `genara-${word}`).sort());
    const entry = CATALOG.find((candidate) => candidate.package === manifest.genara.package);
    expect(entry).toBeDefined();
    expect(entry!.summary).toBe(manifest.genara.summary);
    expect([...entry!.words].sort()).toEqual([...manifest.genara.commands].sort());
  });
}

test('the core is the executable genara', () => {
  expect(readManifest('extension-manager').bin).toEqual({ genara: 'dist/main.js' });
});

test('no word belongs to two extensions', () => {
  const words = CATALOG.flatMap((entry) => entry.words);
  expect(new Set(words).size).toBe(words.length);
  expect(words).not.toContain('help');
  expect(words).not.toContain('extension');
});
