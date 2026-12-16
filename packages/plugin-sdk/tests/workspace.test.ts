import { describe, expect, it } from 'bun:test';

import { MemoryStore } from '../src/kernel/memory-store.js';
import { RecordingWorkspace, normalizePath } from '../src/kernel/workspace.js';

// The workspace records every mutation against the plugin that made it, which is how ownedPaths
// is DERIVED instead of declared. Get created-vs-modified wrong and a plugin claims files it
// only touched, or loses the ones it made.
const workspace = (files: Record<string, string> = {}) => {
  const store = new MemoryStore();
  for (const [path, content] of Object.entries(files)) store.write(path, content);
  return { store, ws: new RecordingWorkspace(store) };
};

describe('normalizePath', () => {
  it('accepts a relative path and unifies the separator', () => {
    expect(normalizePath('src\\app\\main.ts')).toBe('src/app/main.ts');
    expect(normalizePath('./src/main.ts')).toBe('src/main.ts');
  });

  // The store has no cwd, so the guard is purely lexical -- and it has to be, because a
  // plugin that escapes the workspace writes into the generated project's host.
  it('refuses an absolute path, a drive letter and a traversal', () => {
    expect(() => normalizePath('/etc/passwd')).toThrow('relative');
    expect(() => normalizePath('C:\\Windows')).toThrow('relative');
    expect(() => normalizePath('src/../../secrets')).toThrow('upwards');
    expect(() => normalizePath('./')).toThrow('empty');
  });
});

describe('RecordingWorkspace', () => {
  it('reads what the store holds, and null for what it does not', async () => {
    const { ws } = workspace({ 'a.ts': 'x' });

    expect(await ws.read('a.ts')).toBe('x');
    expect(await ws.read('missing.ts')).toBeNull();
  });

  // Created vs modified is judged against the tree as it stood when THIS plugin started.
  it('calls a file created only when it was not there at the start', async () => {
    const { ws } = workspace({ 'old.ts': 'x' });

    await ws.write('new.ts', 'a');
    await ws.write('old.ts', 'b');

    expect(ws.report()).toEqual({ created: ['new.ts'], modified: ['old.ts'], deleted: [] });
  });

  it('records a delete and forgets an earlier write to the same path', async () => {
    const { ws } = workspace({ 'gone.ts': 'x' });

    await ws.write('gone.ts', 'y');
    await ws.delete('gone.ts');

    expect(ws.report()).toEqual({ created: [], modified: [], deleted: ['gone.ts'] });
  });

  // Deleting something that was never there is not a change at all.
  it('ignores a delete of a path the store never had', async () => {
    const { ws } = workspace();

    await ws.delete('nothing.ts');

    expect(ws.report()).toEqual({ created: [], modified: [], deleted: [] });
  });

  // Writing again after a delete is a modification, not a creation: the path existed.
  it('counts a rewrite after a delete as modified', async () => {
    const { ws } = workspace({ 'x.ts': 'a' });

    await ws.delete('x.ts');
    await ws.write('x.ts', 'b');

    expect(ws.report()).toEqual({ created: [], modified: ['x.ts'], deleted: [] });
  });

  it('lists everything, or one prefix without catching a sibling that shares it', async () => {
    const { ws } = workspace({ 'src/a.ts': '1', 'src-other/b.ts': '2', 'src': '3' });

    expect((await ws.list()).sort()).toEqual(['src', 'src-other/b.ts', 'src/a.ts']);
    expect((await ws.list('src')).sort()).toEqual(['src', 'src/a.ts']);
  });

  it('says whether a path exists', async () => {
    const { ws } = workspace({ 'a.ts': 'x' });

    expect(await ws.exists('a.ts')).toBe(true);
    expect(await ws.exists('b.ts')).toBe(false);
  });

  describe('mergeJson', () => {
    it('creates the file when there is none', async () => {
      const { ws } = workspace();

      await ws.mergeJson('package.json', { name: 'app' });

      expect(JSON.parse((await ws.read('package.json'))!)).toEqual({ name: 'app' });
    });

    // Objects merge key by key; arrays and scalars from the patch REPLACE what is there --
    // otherwise two plugins appending to the same array would each see half of it.
    it('merges objects deeply and replaces arrays and scalars', async () => {
      const { ws } = workspace({
        'package.json': JSON.stringify({
          name: 'app',
          scripts: { build: 'tsc', test: 'bun test' },
          files: ['dist'],
          version: 1,
        }),
      });

      await ws.mergeJson('package.json', {
        scripts: { test: 'vitest' },
        files: ['lib'],
        version: 2,
      });

      expect(JSON.parse((await ws.read('package.json'))!)).toEqual({
        name: 'app',
        scripts: { build: 'tsc', test: 'vitest' },
        files: ['lib'],
        version: 2,
      });
    });

    it('refuses a target that is not a JSON object', async () => {
      const { ws } = workspace({ 'list.json': '[1,2]' });

      await expect(ws.mergeJson('list.json', { a: 1 })).rejects.toThrow('not a JSON object');
    });

    it('writes the merged file with a trailing newline', async () => {
      const { ws } = workspace();

      await ws.mergeJson('a.json', { a: 1 });

      expect((await ws.read('a.json'))!.endsWith('\n')).toBe(true);
    });
  });
});
