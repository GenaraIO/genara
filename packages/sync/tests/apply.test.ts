import { afterEach, describe, expect, test } from 'bun:test';
import { sha256 } from '@genara-io/plugin-sdk';
import { diffRenders } from '@genara-io/engine';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DiskStore } from '../src/disk-store';
import { applyDiff, rejects } from '../src/apply';

const roots: string[] = [];

const freshRoot = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-cli-'));
  roots.push(root);
  return root;
};

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('applyDiff', () => {
  const tree = (entries: Record<string, string>) => new Map(Object.entries(entries));

  test('applies edits, creates and deletes, and keeps delivered tasks', () => {
    const store = new DiskStore(freshRoot());
    store.write('src/a.ts', 'line 1\nline 2\n');
    store.write('src/gone.ts', 'old\n');
    store.write('genara/tasks/t.md', 'task\n');
    const changeSet = diffRenders(
      tree({ 'src/a.ts': 'line 1\nline 2\n', 'src/gone.ts': 'old\n', 'genara/tasks/t.md': 'task\n' }),
      tree({ 'src/a.ts': 'line 1\nline two\n', 'src/new.ts': 'new\n' }),
    );

    const result = applyDiff(store, changeSet);

    expect(result.changed.sort()).toEqual(['src/a.ts', 'src/new.ts']);
    expect(result.deleted).toEqual(['src/gone.ts']);
    expect(store.read('src/a.ts')).toBe('line 1\nline two\n');
    expect(store.read('genara/tasks/t.md')).toBe('task\n');
    expect(result.conflicts).toEqual([]);
  });

  test('leaves a conflicting file untouched and reports it', () => {
    const store = new DiskStore(freshRoot());
    store.write('src/a.ts', 'rewritten by hand\n');
    const changeSet = diffRenders(tree({ 'src/a.ts': 'line 1\n' }), tree({ 'src/a.ts': 'line one\n' }));

    const result = applyDiff(store, changeSet);

    expect(result.conflicts).toEqual([expect.objectContaining({ path: 'src/a.ts' })]);
    expect(result.changed).toEqual([]);
    expect(store.read('src/a.ts')).toBe('rewritten by hand\n');
  });

  test('does not take the end of a line for the line it looks for', () => {
    const store = new DiskStore(freshRoot());
    store.write('src/a.ts', '// run();\nstop();\n');
    const changeSet = diffRenders(tree({ 'src/a.ts': 'run();\nstop();\n' }), tree({ 'src/a.ts': 'runAll();\nstop();\n' }));

    expect(applyDiff(store, changeSet).conflicts).toEqual([{ path: 'src/a.ts', reason: 'search-not-found' }]);
    expect(store.read('src/a.ts')).toBe('// run();\nstop();\n');
  });

  test('skips a delete of a file that is already gone', () => {
    const store = new DiskStore(freshRoot());
    const changeSet = { ops: [{ op: 'delete' as const, path: 'src/x.ts', expectedSha256: 'x' }] };

    expect(applyDiff(store, changeSet).deleted).toEqual([]);
  });
});

describe('rejects', () => {
  const ops = [
    { op: 'create' as const, path: 'new.ts', content: 'new\n' },
    { op: 'edit' as const, path: 'a.ts', expectedSha256: sha256('x\n'), edits: [{ search: 'x\n', replace: 'y\n' }] },
    { op: 'delete' as const, path: 'gone.ts', expectedSha256: 'h' },
    { op: 'rename' as const, from: 'old.ts', to: 'moved.ts', expectedSha256: 'h' },
  ];

  test('keeps what did not apply for every conflicting path', () => {
    const result = rejects({ ops }, [
      { path: 'new.ts', reason: 'exists' },
      { path: 'a.ts', reason: 'search-not-found' },
      { path: 'gone.ts', reason: 'modified' },
      { path: 'moved.ts', reason: 'exists' },
    ]);

    expect(result.get('new.ts')).toBe('new\n');
    expect(result.get('a.ts')).toContain('-x\n+y');
    expect(result.get('gone.ts')).toBe('deleted upstream: gone.ts\n');
    expect(result.get('moved.ts')).toBe('renamed upstream: old.ts -> moved.ts\n');
  });

  test('skips a conflict no op names', () => {
    expect(rejects({ ops }, [{ path: 'other.ts', reason: 'missing' }]).size).toBe(0);
  });
});
