import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyChangeSet, applyChangeSetToWorkspace, diffRenders, unifiedDiff, type ChangeSet, type FileTree } from '../src/kernel/change-set';
import { MemoryStore } from '../src/kernel/memory-store';
import { RecordingWorkspace } from '../src/kernel/workspace';
import { sha256 } from '@genara-io/plugin-sdk';

const tree = (files: Record<string, string>): FileTree => new Map(Object.entries(files));

const roundTrip = (before: FileTree, after: FileTree) => {
  const result = applyChangeSet(before, diffRenders(before, after));
  expect(result.conflicts).toEqual([]);
  expect(result.drifted).toEqual([]);
  expect(Object.fromEntries([...result.files].sort())).toEqual(Object.fromEntries([...after].sort()));
};

describe('diffRenders', () => {
  it('emits nothing for identical trees', () => {
    expect(diffRenders(tree({ a: 'x\n' }), tree({ a: 'x\n' }))).toEqual({ ops: [] });
  });

  it('orders renames, deletes, edits, creates, each by path', () => {
    const before = tree({ 'old.md': 'same\n', 'gone.md': 'bye\n', 'b.ts': '1\n', 'a.ts': '1\n' });
    const after = tree({ 'new.md': 'same\n', 'b.ts': '2\n', 'a.ts': '2\n', 'z.md': 'z\n', 'y.md': 'y\n' });
    expect(diffRenders(before, after).ops.map((op) => [op.op, op.op === 'rename' ? op.to : op.path])).toEqual([
      ['rename', 'new.md'],
      ['delete', 'gone.md'],
      ['edit', 'a.ts'],
      ['edit', 'b.ts'],
      ['create', 'y.md'],
      ['create', 'z.md'],
    ]);
  });

  it('keeps an edit to the changed lines when they are unique', () => {
    const [op] = diffRenders(tree({ f: 'a\nb\nc\n' }), tree({ f: 'a\nB\nc\n' })).ops;
    expect(op).toEqual({ op: 'edit', path: 'f', expectedSha256: sha256('a\nb\nc\n'), edits: [{ search: 'b\n', replace: 'B\n' }] });
  });

  it('widens a block with context until its search text occurs once', () => {
    const before = '}\nx\n}\ny\n}\n';
    const [op] = diffRenders(tree({ f: before }), tree({ f: '}\nx\n}\ny\n};\n' })).ops;
    expect(op?.op === 'edit' && op.edits).toEqual([{ search: 'y\n}\n', replace: 'y\n};\n' }]);
  });

  it('merges blocks whose context runs into each other', () => {
    const before = 'k\nk\nk\nk\n';
    const after = 'k\nA\nk\nB\nk\n';
    const [op] = diffRenders(tree({ f: before }), tree({ f: after })).ops;
    expect(op?.op === 'edit' && op.edits).toHaveLength(1);
    roundTrip(tree({ f: before }), tree({ f: after }));
  });

  it('merges a widened block into the one after it', () => {
    const before = 'q\nq\nq\nunique\nq\n';
    const after = 'q\nN\nq\nq\nUNIQUE\nq\n';
    roundTrip(tree({ f: before }), tree({ f: after }));
  });

  it('turns a binary change into a create that names the content it replaces', () => {
    const [op] = diffRenders(tree({ 'logo.png': 'a\u0000b' }), tree({ 'logo.png': 'c\u0000d' })).ops;
    expect(op).toEqual({ op: 'create', path: 'logo.png', content: 'c\u0000d', expectedSha256: sha256('a\u0000b') });
  });

  it('fills an empty file with one empty-search block', () => {
    const [op] = diffRenders(tree({ f: '' }), tree({ f: 'hello' })).ops;
    expect(op?.op === 'edit' && op.edits).toEqual([{ search: '', replace: 'hello' }]);
    roundTrip(tree({ f: '' }), tree({ f: 'hello' }));
  });

  it('handles a missing final newline on either side', () => {
    roundTrip(tree({ f: 'a\nb' }), tree({ f: 'a\nb\n' }));
    roundTrip(tree({ f: 'a\nb\n' }), tree({ f: 'a\nc' }));
    roundTrip(tree({ f: 'a\nb\n' }), tree({ f: '' }));
  });
});

describe('applyChangeSet', () => {
  const sha = sha256('v1\n');

  it('keeps a hand edit outside the blocks and reports the file as drifted', () => {
    const changeSet = diffRenders(tree({ f: 'head\nbody\ntail\n' }), tree({ f: 'head\nBODY\ntail\n' }));
    const result = applyChangeSet(tree({ f: 'head\nbody\ntail\nmine\n' }), changeSet);
    expect(result.files.get('f')).toBe('head\nBODY\ntail\nmine\n');
    expect(result.conflicts).toEqual([]);
    expect(result.drifted).toEqual(['f']);
  });

  it('reports a block whose text is gone or no longer unique, and leaves the file alone', () => {
    const changeSet = diffRenders(tree({ f: 'a\nb\nc\n' }), tree({ f: 'a\nB\nc\n' }));
    expect(applyChangeSet(tree({ f: 'a\nc\n' }), changeSet)).toMatchObject({
      files: new Map([['f', 'a\nc\n']]),
      conflicts: [{ path: 'f', reason: 'search-not-found' }],
    });
    expect(applyChangeSet(tree({ f: 'b\nb\n' }), changeSet).conflicts).toEqual([{ path: 'f', reason: 'search-ambiguous' }]);
  });

  it('refuses overlapping blocks and an empty search in a non-empty file', () => {
    const overlap: ChangeSet = { ops: [{ op: 'edit', path: 'f', expectedSha256: '', edits: [{ search: 'abc', replace: '' }, { search: 'bcd', replace: '' }] }] };
    expect(applyChangeSet(tree({ f: 'abcd' }), overlap).conflicts).toEqual([{ path: 'f', reason: 'edits-overlap' }]);
    const empty: ChangeSet = { ops: [{ op: 'edit', path: 'f', expectedSha256: '', edits: [{ search: '', replace: 'x' }] }] };
    expect(applyChangeSet(tree({ f: 'abc' }), empty).conflicts).toEqual([{ path: 'f', reason: 'search-ambiguous' }]);
  });

  it('reports an edit or rename of a file that is not there', () => {
    const changeSet: ChangeSet = {
      ops: [
        { op: 'edit', path: 'f', expectedSha256: sha, edits: [{ search: 'v1', replace: 'v2' }] },
        { op: 'rename', from: 'r', to: 's', expectedSha256: sha },
      ],
    };
    expect(applyChangeSet(tree({}), changeSet).conflicts).toEqual([
      { path: 'f', reason: 'missing' },
      { path: 'r', reason: 'missing' },
    ]);
  });

  it('never renames onto an existing file, and moves a hand-edited one as drifted', () => {
    const changeSet: ChangeSet = { ops: [{ op: 'rename', from: 'r', to: 's', expectedSha256: sha }] };
    expect(applyChangeSet(tree({ r: 'v1\n', s: 'x' }), changeSet).conflicts).toEqual([{ path: 's', reason: 'exists' }]);
    const moved = applyChangeSet(tree({ r: 'mine\n' }), changeSet);
    expect([...moved.files]).toEqual([['s', 'mine\n']]);
    expect(moved.drifted).toEqual(['s']);
  });

  it('deletes only the content it was computed against; a missing file is already done', () => {
    const changeSet: ChangeSet = { ops: [{ op: 'delete', path: 'f', expectedSha256: sha }] };
    expect(applyChangeSet(tree({ f: 'v1\n' }), changeSet).files.size).toBe(0);
    expect(applyChangeSet(tree({}), changeSet).conflicts).toEqual([]);
    expect(applyChangeSet(tree({ f: 'mine\n' }), changeSet)).toMatchObject({
      files: new Map([['f', 'mine\n']]),
      conflicts: [{ path: 'f', reason: 'modified' }],
    });
  });

  it('creates over an existing file only when it is the expected one or already identical', () => {
    const fresh: ChangeSet = { ops: [{ op: 'create', path: 'f', content: 'v2\n' }] };
    expect(applyChangeSet(tree({ f: 'v2\n' }), fresh).conflicts).toEqual([]);
    expect(applyChangeSet(tree({ f: 'mine\n' }), fresh).conflicts).toEqual([{ path: 'f', reason: 'exists' }]);
    const replace: ChangeSet = { ops: [{ op: 'create', path: 'f', content: 'v2\n', expectedSha256: sha }] };
    expect(applyChangeSet(tree({ f: 'v1\n' }), replace).files.get('f')).toBe('v2\n');
    expect(applyChangeSet(tree({ f: 'mine\n' }), replace).conflicts).toEqual([{ path: 'f', reason: 'exists' }]);
  });
});

describe('unifiedDiff', () => {
  it('is the per-file fallback in plain unified diff form', () => {
    const patch = unifiedDiff('src/a.ts', 'a\nb\n', 'a\nc\n');
    expect(patch).toContain('--- a/src/a.ts');
    expect(patch).toContain('+++ b/src/a.ts');
    expect(patch).toContain('-b\n+c\n');
  });
});

describe('applyChangeSet(old, diffRenders(old, new)) == new', () => {
  // Deterministic PRNG (mulberry32), so a failing seed reproduces.
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // A tiny line vocabulary on purpose: repeated lines are what makes blocks ambiguous.
  const VOCABULARY = ['{\n', '}\n', 'x\n', 'return;\n', '\n', 'a', 'b\n'];

  const randomFile = (next: () => number): string =>
    Array.from({ length: Math.floor(next() * 12) }, () => VOCABULARY[Math.floor(next() * VOCABULARY.length)]).join('');

  const mutate = (next: () => number, text: string): string => {
    // Split after every newline, keeping each newline on its own line.
    const lines = text.split(/(?<=\n)/);
    for (let step = Math.floor(next() * 4); step >= 0; step -= 1) {
      const at = Math.floor(next() * (lines.length + 1));
      const roll = next();
      if (roll < 0.4) lines.splice(at, 0, VOCABULARY[Math.floor(next() * VOCABULARY.length)]!);
      else if (roll < 0.7) lines.splice(at, 1);
      else lines.splice(at, 1, VOCABULARY[Math.floor(next() * VOCABULARY.length)]!);
    }
    return lines.join('');
  };

  it('holds for 2000 random trees', () => {
    for (let seed = 1; seed <= 2000; seed += 1) {
      const next = random(seed);
      const before = new Map<string, string>();
      const after = new Map<string, string>();
      for (let file = 0; file < 6; file += 1) {
        const path = `f${file}.txt`;
        const content = randomFile(next);
        const roll = next();
        if (roll < 0.15) before.set(path, content);
        else if (roll < 0.3) after.set(path, content);
        else if (roll < 0.4) {
          before.set(path, content);
          after.set(`moved/${path}`, content);
        } else {
          before.set(path, content);
          after.set(path, roll < 0.5 ? content : mutate(next, content));
        }
      }
      roundTrip(before, after);
    }
  });

  it('holds for real catalog renders, both directions', () => {
    const fixture = JSON.parse(readFileSync(join(import.meta.dir, 'fixtures/catalog-renders.json'), 'utf8')) as {
      before: Record<string, string>;
      after: Record<string, string>;
    };
    roundTrip(tree(fixture.before), tree(fixture.after));
    roundTrip(tree(fixture.after), tree(fixture.before));
  });
});

describe('applyChangeSetToWorkspace', () => {
  it('writes, deletes and renames through the workspace and reports conflicts', async () => {
    const store = new MemoryStore();
    store.write('keep.md', 'a\nb\n');
    store.write('gone.md', 'bye\n');
    store.write('move.md', 'm\n');
    store.write('mine.md', 'x\n');
    const workspace = new RecordingWorkspace(store);
    const conflicts = await applyChangeSetToWorkspace(workspace, {
      ops: [
        { op: 'rename', from: 'move.md', to: 'moved.md', expectedSha256: sha256('m\n') },
        { op: 'delete', path: 'gone.md', expectedSha256: sha256('bye\n') },
        { op: 'edit', path: 'keep.md', expectedSha256: sha256('a\nb\n'), edits: [{ search: 'b\n', replace: 'B\n' }] },
        { op: 'edit', path: 'mine.md', expectedSha256: '', edits: [{ search: 'nope', replace: '' }] },
        { op: 'create', path: 'new.md', content: 'n\n' },
      ],
    });
    expect(conflicts).toEqual([{ path: 'mine.md', reason: 'search-not-found' }]);
    expect(store.snapshot()).toEqual({ 'keep.md': 'a\nB\n', 'mine.md': 'x\n', 'moved.md': 'm\n', 'new.md': 'n\n' });
    expect(workspace.report()).toEqual({ created: ['moved.md', 'new.md'], modified: ['keep.md'], deleted: ['gone.md', 'move.md'] });
  });
});
