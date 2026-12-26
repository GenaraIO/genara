import { describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { diffRenders, MemoryStore, mergeLines } from '@genara-io/engine';
import { buildPlaces, formatPlaces, listConflicts, parsePlaces, resolvePlaces, type Place } from '../src/reject';
import { syncFolder } from '../src/sync-folder';

const text = (...lines: string[]): string => lines.map((line) => `${line}\n`).join('');
const FILE = 'src/a.ts';
const BASE = text('one', 'two', 'three', 'four', 'five', 'six', 'seven');
const MINE = text('one', 'my two', 'three', 'four', 'my five', 'six', 'seven');
const THEIRS = text('one', 'new two', 'new too', 'three', 'four', 'new five', 'six', 'SEVEN');

const pull = (store: MemoryStore, before: string, after: string) =>
  syncFolder({ root: '/p', store, requestSync: async () => ({ spec: {}, changeSet: diffRenders(new Map([[FILE, before]]), new Map([[FILE, after]])), previous: { [FILE]: before } }) });

async function openStore(): Promise<MemoryStore> {
  const store = new MemoryStore();
  store.write(FILE, MINE);
  expect(await pull(store, BASE, THEIRS)).toMatchObject({ written: [FILE], merged: [FILE], conflicts: [FILE] });
  return store;
}

const placesOf = (store: MemoryStore): Place[] => {
  const [conflict] = listConflicts(store);
  return conflict?.kind === 'places' ? conflict.places : [];
};

describe('a pull over an edited file', () => {
  it('takes what goes together and lists the other places, each with what the render changed', async () => {
    const store = await openStore();
    expect(store.read(FILE)).toBe(MINE.replace('seven', 'SEVEN'));
    expect(listConflicts(store)).toEqual([
      {
        file: FILE,
        kind: 'places',
        places: [
          { number: 1, fits: true, line: 1, before: ['one\n', 'my two\n', 'three\n', 'four\n'], after: ['one\n', 'new two\n', 'new too\n', 'three\n', 'four\n'], change: ['-two', '+new two', '+new too'] },
          { number: 2, fits: true, line: 3, before: ['three\n', 'four\n', 'my five\n', 'six\n', 'SEVEN\n'], after: ['three\n', 'four\n', 'new five\n', 'six\n', 'SEVEN\n'], change: ['-five', '+new five'] },
        ],
      },
    ]);
  });

  it('takes one place, keeps the other, and is done when none is left', async () => {
    const store = await openStore();
    expect(resolvePlaces(store, FILE, placesOf(store), { take: [1], keepRest: false })).toEqual({ file: FILE, taken: 1, left: 1, deleted: false, misfits: [] });
    expect(store.read(FILE)).toBe(text('one', 'new two', 'new too', 'three', 'four', 'my five', 'six', 'SEVEN'));
    // The place that is left moved down by the line the first one added.
    expect(placesOf(store)).toMatchObject([{ number: 1, fits: true, line: 4, change: ['-five', '+new five'] }]);
    resolvePlaces(store, FILE, placesOf(store), { take: [], keepRest: true });
    expect(store.read(`${FILE}.rej`)).toBeNull();
    expect(store.read(FILE)).toContain('my five');
  });

  it('takes all of them, which gives the render where nothing else was edited', async () => {
    const store = await openStore();
    expect(resolvePlaces(store, FILE, placesOf(store), { take: 'all', keepRest: false })).toMatchObject({ taken: 2, left: 0 });
    expect(store.read(FILE)).toBe(THEIRS);
    expect(listConflicts(store)).toEqual([]);
  });

  it('writes nothing when a place was edited since, and finds one that only moved', async () => {
    const store = await openStore();
    store.write(FILE, `// a line more\n${store.read(FILE)!.replace('my two', 'my own two')}`);
    const places = placesOf(store);
    expect(places).toMatchObject([{ fits: false }, { fits: true }]);
    const before = store.read(FILE);
    expect(resolvePlaces(store, FILE, places, { take: 'all', keepRest: false })).toMatchObject({ taken: 0, left: 2, misfits: [1] });
    expect(store.read(FILE)).toBe(before);
    resolvePlaces(store, FILE, places, { take: [2], keepRest: true });
    expect(store.read(FILE)).toBe(before!.replace('my five', 'new five'));
  });

  it('keeps an earlier place open over the next pull, once', async () => {
    const store = await openStore();
    await pull(store, THEIRS, THEIRS.replace('new five', 'newer five'));
    expect(placesOf(store).map((place) => place.after.filter((line) => line.startsWith('new')))).toEqual([['new two\n', 'new too\n'], ['newer five\n']]);
    expect((await pull(store, THEIRS, THEIRS)).conflicts).toEqual([FILE]);
  });

  it('shows how a file differs that the render wants to create, and one that is gone as a whole', async () => {
    const store = new MemoryStore();
    store.write('new.ts', 'mine\nsame\n');
    const create = { op: 'create' as const, path: 'new.ts', content: 'theirs\nsame\n' };
    await syncFolder({ root: '/p', store, requestSync: async () => ({ spec: {}, changeSet: { ops: [create] } }) });
    expect(listConflicts(store)).toMatchObject([{ file: 'new.ts', places: [{ before: ['mine\n', 'same\n'], after: ['theirs\n', 'same\n'], change: [] }] }]);
  });
});

describe('the text of a .rej', () => {
  const merge = (base: string, mine: string, theirs: string) => {
    const { content, clashes } = mergeLines(base, mine, theirs);
    return { content, places: buildPlaces(content, clashes) };
  };

  it('reads back what was written, with lines that look like a diff and a last line without its end', () => {
    for (const [base, mine, theirs] of [[BASE, MINE, THEIRS], ['a', '-- a', '++ b'], ['a\nb', 'a\n@@ -1 +1 @@', 'a\n# -c\n'], ['a\nb\n', 'a\n', 'a\nc\n'], ['', 'm\n', 't\n']] as const) {
      const { places } = merge(base, mine, theirs);
      expect(places.length).toBeGreaterThan(0);
      expect(parsePlaces(formatPlaces(FILE, places))).toEqual(places);
    }
  });

  it('reads the .rej of an earlier version, a patch per edit without a place in the file', () => {
    const old = `===================================================================\n--- a/${FILE}\n+++ b/${FILE}\n@@ -1,1 +1,1 @@\n-two\n+new two\n===================================================================\n--- a/${FILE}\n+++ b/${FILE}\n@@ -1 +1,2 @@\n six\n+more\n`;
    expect(parsePlaces(old)).toEqual([{ line: 1, before: ['two\n'], after: ['new two\n'], change: [] }, { line: 1, before: ['six\n'], after: ['six\n', 'more\n'], change: [] }]);
    const store = new MemoryStore({ [FILE]: BASE });
    resolvePlaces(store, FILE, parsePlaces(old), { take: 'all', keepRest: false });
    expect(store.read(FILE)).toBe(BASE.replace('two', 'new two').replace('six\n', 'six\nmore\n'));
  });

  it('is a patch that patch and git apply take', () => {
    const { content, places } = merge(BASE, MINE, THEIRS);
    for (const command of [['patch', '-p1', '-s', '-i', 'a.rej'], ['git', 'apply', 'a.rej']]) {
      const dir = mkdtempSync(path.join(tmpdir(), 'genara-rej-'));
      try {
        writeFileSync(path.join(dir, 'a.ts'), content);
        writeFileSync(path.join(dir, 'a.rej'), formatPlaces('a.ts', places));
        const run = Bun.spawnSync(command, { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() } });
        expect(`${command[0]} ${run.exitCode} ${run.stderr.toString()}`).toBe(`${command[0]} 0 `);
        expect(readFileSync(path.join(dir, 'a.ts'), 'utf8')).toBe(THEIRS);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});
