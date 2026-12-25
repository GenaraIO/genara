import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { diffRenders } from '@genara-io/engine';
import { DiskStore, listConflicts, syncFolder } from '@genara-io/sync';
import { writeProjectState } from '../../../packages/core/src/config';
import { findConflict, formatConflicts, resolveConflict, type ResolveOptions } from '../src/conflicts';

const FILE = 'services/shop/src/orders.ts';
const MAIN = path.join(import.meta.dir, '..', 'src', 'main.ts');
const text = (...lines: string[]): string => lines.map((line) => `${line}\n`).join('');
const BASE = text('one', 'two', 'three', 'four', 'five', 'six', 'seven');
const MINE = text('one', 'my two', 'three', 'four', 'my five', 'six', 'seven');
const THEIRS = text('one', 'new two', 'three', 'four', 'new five', 'six', 'seven');

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A project folder after a pull that changed two lines the user had changed as well; without `after` the render dropped the file. */
async function openProject(after: string | null = THEIRS): Promise<string> {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-conflicts-'));
  roots.push(root);
  writeProjectState(root, { projectId: 'p-local', backend: 'local' });
  mkdirSync(path.join(root, path.dirname(FILE)), { recursive: true });
  writeFileSync(path.join(root, FILE), MINE);
  const next = new Map(after === null ? [] : [[FILE, after]]);
  await syncFolder({ root, store: new DiskStore(root), requestSync: async () => ({ spec: {}, changeSet: diffRenders(new Map([[FILE, BASE]]), next), previous: { [FILE]: BASE } }) });
  return root;
}

const read = (root: string): string => readFileSync(path.join(root, FILE), 'utf8');
const isOpen = (root: string): boolean => existsSync(path.join(root, `${FILE}.rej`));
const resolve = (root: string, options: ResolveOptions) => {
  const store = new DiskStore(root);
  return resolveConflict(store, listConflicts(store)[0]!, options);
};

describe('genara conflicts', () => {
  it('shows each place with its number, what the render changed and what taking it does', async () => {
    const lines = formatConflicts(listConflicts(new DiskStore(await openProject())));
    expect(lines[0]).toBe(FILE);
    expect(lines.filter((line) => line.startsWith('  place '))).toHaveLength(2);
    expect(lines).toEqual(expect.arrayContaining(['      -two', '      +new two', '      -my two', '      -my five', '      +new five']));
    expect(lines.at(-1)).toStartWith('next: genara resolve <file>');
    expect(formatConflicts([])).toEqual(['no conflicts']);
  });

  it('says what to do about an edited file the render no longer has', async () => {
    const root = await openProject(null);
    expect(formatConflicts(listConflicts(new DiskStore(root)))[1]).toContain('--theirs deletes it, --mine keeps it');
    expect(() => resolve(root, { take: '1' })).toThrow('has no places to take');
    expect(resolve(root, { theirs: true })).toMatchObject({ deleted: true });
    expect(existsSync(path.join(root, FILE))).toBe(false);
    expect(isOpen(root)).toBe(false);
  });

  it('finds a file named from a subfolder, from the project folder, or by its .rej', async () => {
    const root = await openProject();
    const all = listConflicts(new DiskStore(root));
    const inside = path.join(root, 'services/shop');
    for (const name of ['src/orders.ts', FILE, `${FILE}.rej`, path.join(root, FILE)]) expect(findConflict(all, root, name, inside).file).toBe(FILE);
    expect(() => findConflict(all, root, 'src/other.ts', inside)).toThrow('src/other.ts has no conflict');
  });
});

describe('genara resolve', () => {
  it('takes the named places and leaves the others open', async () => {
    const root = await openProject();
    expect(resolve(root, { take: '2' })).toMatchObject({ taken: 1, left: 1 });
    expect(read(root)).toBe(MINE.replace('my five', 'new five'));
    expect(isOpen(root)).toBe(true);
  });

  it('takes some and keeps the rest, takes all, or keeps the file', async () => {
    for (const [options, expected] of [
      [{ take: '1', mine: true }, MINE.replace('my two', 'new two')],
      [{ take: '1, 2' }, THEIRS],
      [{ theirs: true }, THEIRS],
      [{ mine: true }, MINE],
    ] as [ResolveOptions, string][]) {
      const root = await openProject();
      expect(resolve(root, options)).toMatchObject({ left: 0 });
      expect(read(root)).toBe(expected);
      expect(isOpen(root)).toBe(false);
    }
  });

  it('writes nothing for a choice that is missing, contradictory, unknown or outdated', async () => {
    const root = await openProject();
    expect(() => resolve(root, {})).toThrow('how should');
    expect(() => resolve(root, { theirs: true, mine: true })).toThrow('stands alone');
    expect(() => resolve(root, { take: '3' })).toThrow('there is no place 3');
    expect(() => resolve(root, { take: 'all' })).toThrow('--take needs numbers, not all');
    expect(read(root)).toBe(MINE);
    writeFileSync(path.join(root, FILE), MINE.replace('my two', 'my own two'));
    expect(() => resolve(root, { theirs: true })).toThrow('your file has changed at place 1');
    expect(read(root)).toContain('my five');
    expect(isOpen(root)).toBe(true);
  });
});

describe('the commands', () => {
  const runCli = (root: string, ...args: string[]) => {
    const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, MAIN, ...args], { cwd: path.join(root, 'services/shop'), stdin: 'ignore' });
    return { exitCode, stdout: stdout.toString(), stderr: stderr.toString() };
  };

  it('list and finish a conflict from a subfolder, as text and as JSON, without a question', async () => {
    const root = await openProject();
    expect(JSON.parse(runCli(root, 'conflicts', '--json').stdout)).toMatchObject({ conflicts: [{ file: FILE, places: [{ number: 1 }, { number: 2 }] }] });
    expect(runCli(root, 'resolve', 'src/orders.ts')).toMatchObject({ exitCode: 2 });
    expect(runCli(root, 'resolve', 'src/orders.ts', '--take', '1').stdout).toContain('1 still open and numbered anew');
    expect(runCli(root, 'resolve', 'src/orders.ts', '--theirs')).toMatchObject({ exitCode: 0, stdout: expect.stringContaining('no conflicts left') });
    expect(read(root)).toBe(THEIRS);
    expect(runCli(root, 'conflicts')).toMatchObject({ exitCode: 0, stdout: 'no conflicts\n' });
  });
});
