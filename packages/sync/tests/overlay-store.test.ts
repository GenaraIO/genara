import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DiskStore, OverlayStore } from '../src';

const roots: string[] = [];
const openStores = (files: Record<string, string>): { root: string; store: OverlayStore } => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-overlay-'));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text);
  return { root, store: new OverlayStore(new DiskStore(root)) };
};

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('OverlayStore', () => {
  it('reads its own writes and removes, and leaves the folder as it was', () => {
    const { root, store } = openStores({ 'a.ts': 'a\n', 'b.ts': 'b\n' });
    store.write('a.ts', 'A\n');
    store.write('new.ts', 'n\n');
    store.remove('b.ts');
    expect([store.read('a.ts'), store.read('b.ts'), store.read('none.ts')]).toEqual(['A\n', null, null]);
    expect(store.list()).toEqual(['a.ts', 'new.ts']);
    expect(readdirSync(root).sort()).toEqual(['a.ts', 'b.ts']);
    expect(readFileSync(path.join(root, 'a.ts'), 'utf8')).toBe('a\n');
  });

  it('lists a diff per changed file and the text of each clash, not the state, new, deleted or unchanged files', () => {
    const { store } = openStores({ 'a.ts': 'a\n', 'b.ts': 'b\n', 'same.ts': 's\n' });
    store.write('same.ts', 's\n');
    store.write('new.ts', 'n\n');
    store.write('b.ts.rej', 'the clash\n');
    store.write('a.ts', 'A\n');
    store.write('.genara/spec.json', '{}');
    store.remove('b.ts');
    const diffs = store.listDiffs();
    expect(diffs.map(({ path: file, clash }) => [file, clash])).toEqual([['a.ts', false], ['b.ts', true]]);
    expect(diffs[0]!.diff).toContain('--- a/a.ts');
    expect(diffs[0]!.diff).toContain('-a\n+A\n');
    expect(diffs[1]!.diff).toBe('the clash\n');
  });
});
