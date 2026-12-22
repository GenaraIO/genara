import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { DiskStore } from '../../src/sync/disk-store';

// The kernel's FileStore over a real project directory: everything a plugin writes goes through
// it, so the escape guard is the only thing between a generated file and the user's home.
const roots: string[] = [];
const freshRoot = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'disk-store-'));
  roots.push(root);
  return root;
};

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('DiskStore', () => {
  it('creates the root it is pointed at', () => {
    const root = path.join(freshRoot(), 'nested', 'project');

    new DiskStore(root);

    expect(readFileSync).toBeDefined();
    expect(() => new DiskStore(root)).not.toThrow();
  });

  it('writes a file and creates the directories on the way', () => {
    const root = freshRoot();
    const store = new DiskStore(root);

    store.write('src/app/main.ts', 'export default 1;');

    expect(readFileSync(path.join(root, 'src', 'app', 'main.ts'), 'utf8')).toBe('export default 1;');
    expect(store.read('src/app/main.ts')).toBe('export default 1;');
  });

  it('answers null for a file that is not there', () => {
    expect(new DiskStore(freshRoot()).read('missing.ts')).toBeNull();
  });

  // force: a plugin may remove something a previous run already removed, and that is not an
  // error -- it is the same end state.
  it('takes the folders a removal leaves empty, up to the root, and keeps a folder with something left in it', () => {
    const root = freshRoot();
    const store = new DiskStore(root);
    store.write('services/pay/src/health/health.ts', 'x');
    store.write('services/pay/README.md', 'y');

    store.remove('services/pay/src/health/health.ts');
    expect(existsSync(path.join(root, 'services', 'pay', 'src'))).toBe(false);
    expect(existsSync(path.join(root, 'services', 'pay'))).toBe(true);

    store.remove('services/pay/README.md');
    expect(existsSync(path.join(root, 'services'))).toBe(false);
    expect(existsSync(root)).toBe(true);
    expect(() => store.remove('missing/deeper/file.ts')).not.toThrow();
  });

  it('removes a file, and removing it twice is not a failure', () => {
    const root = freshRoot();
    const store = new DiskStore(root);
    store.write('a.ts', 'x');

    store.remove('a.ts');
    expect(store.read('a.ts')).toBeNull();
    expect(() => store.remove('a.ts')).not.toThrow();
  });

  // The escape guard. `..` is the obvious one; an absolute path is the quieter one, because
  // path.resolve silently discards the root when the second argument is absolute.
  it.each([
    ['a traversal', '../outside.ts'],
    ['a deep traversal', 'src/../../outside.ts'],
    ['an absolute path', path.resolve(path.sep, 'etc', 'passwd')],
  ])('refuses %s', (_label, relative) => {
    const store = new DiskStore(freshRoot());

    expect(() => store.read(relative)).toThrow('escapes the project');
  });

  // A sibling directory whose name merely STARTS with the root would pass a naive
  // startsWith check -- the separator in the comparison is what stops it.
  it('refuses a sibling directory that shares the prefix', () => {
    const parent = freshRoot();
    const store = new DiskStore(path.join(parent, 'project'));

    expect(() => store.read(path.join('..', 'project-other', 'x.ts'))).toThrow(
      'escapes the project',
    );
  });

  it('lists every file, recursively and sorted', () => {
    const root = freshRoot();
    const store = new DiskStore(root);
    store.write('b.ts', '1');
    store.write('src/a.ts', '2');
    store.write('src/deep/c.ts', '3');

    expect(store.list()).toEqual(['b.ts', 'src/a.ts', 'src/deep/c.ts']);
  });

  // node_modules and friends are not project content: walking them would be slow and would
  // hand the kernel thousands of files nobody generated.
  it('skips the directories that are never project content', () => {
    const root = freshRoot();
    const store = new DiskStore(root);
    store.write('keep.ts', '1');
    for (const skipped of ['node_modules', '.git', 'dist', 'coverage']) {
      mkdirSync(path.join(root, skipped), { recursive: true });
      writeFileSync(path.join(root, skipped, 'ignored.ts'), 'x', 'utf8');
    }

    expect(store.list()).toEqual(['keep.ts']);
  });
});

// A cloned repository may hold symbolic links. The lexical guard cannot see them, so a read or a write through one must be refused.
describe('DiskStore symbolic links', () => {
  const outside = () => {
    const dir = freshRoot();
    writeFileSync(path.join(dir, 'secret.txt'), 'secret');
    return dir;
  };

  it('refuses to write through a link to a directory outside the project', () => {
    const root = freshRoot();
    const away = outside();
    symlinkSync(away, path.join(root, 'linked'));

    expect(() => new DiskStore(root).write('linked/new.txt', 'x')).toThrow('symbolic link');
    expect(() => new DiskStore(root).write('linked/deeper/new.txt', 'x')).toThrow('symbolic link');
    expect(() => readFileSync(path.join(away, 'new.txt'))).toThrow();
  });

  it('refuses to read, write or remove a file that is a link to a file outside the project', () => {
    const root = freshRoot();
    const away = outside();
    symlinkSync(path.join(away, 'secret.txt'), path.join(root, 'leak.txt'));
    const store = new DiskStore(root);

    expect(() => store.read('leak.txt')).toThrow('symbolic link');
    expect(() => store.write('leak.txt', 'x')).toThrow('symbolic link');
    expect(() => store.remove('leak.txt')).toThrow('symbolic link');
    expect(readFileSync(path.join(away, 'secret.txt'), 'utf8')).toBe('secret');
  });

  it('refuses a dangling link whose target lies outside', () => {
    const root = freshRoot();
    symlinkSync(path.join(outside(), 'not-there.txt'), path.join(root, 'dangling.txt'));

    expect(() => new DiskStore(root).write('dangling.txt', 'x')).toThrow('symbolic link');
  });

  it('allows a link that stays inside the project', () => {
    const root = freshRoot();
    const store = new DiskStore(root);
    store.write('real.txt', 'x');
    symlinkSync(path.join(root, 'real.txt'), path.join(root, 'alias.txt'));

    expect(store.read('alias.txt')).toBe('x');
  });

  it('does not list links', () => {
    const root = freshRoot();
    const store = new DiskStore(root);
    store.write('real.txt', 'x');
    symlinkSync(outside(), path.join(root, 'dirlink'));
    symlinkSync(path.join(root, 'real.txt'), path.join(root, 'filelink'));

    expect(store.list()).toEqual(['real.txt']);
  });

  it('works under a project root that is itself reached through a link', () => {
    const real = freshRoot();
    const base = freshRoot();
    const viaLink = path.join(base, 'project');
    symlinkSync(real, viaLink);
    const store = new DiskStore(viaLink);

    store.write('a.txt', 'x');

    expect(store.read('a.txt')).toBe('x');
    expect(readFileSync(path.join(real, 'a.txt'), 'utf8')).toBe('x');
  });
});
