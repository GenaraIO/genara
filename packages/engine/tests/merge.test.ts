import { describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mergeLines } from '../src/kernel/merge';

const text = (...lines: string[]): string => lines.map((line) => `${line}\n`).join('');
const BASE = text('a', 'b', 'c', 'd', 'e', 'f');

describe('mergeLines', () => {
  it('takes what only one side changed, and the same change once', () => {
    expect(mergeLines(BASE, text('A', 'b', 'c', 'd', 'e', 'f'), text('a', 'b', 'c', 'd', 'e', 'F', 'g'))).toEqual({ content: text('A', 'b', 'c', 'd', 'e', 'F', 'g'), clashes: [] });
    expect(mergeLines(BASE, text('a', 'X', 'c', 'd', 'e', 'f'), text('a', 'X', 'c', 'd', 'f'))).toEqual({ content: text('a', 'X', 'c', 'd', 'f'), clashes: [] });
    expect(mergeLines(BASE, BASE, '')).toEqual({ content: '', clashes: [] });
    expect(mergeLines('', 'mine\n', '')).toEqual({ content: 'mine\n', clashes: [] });
  });

  it('keeps mine where both changed the same lines, says where, and still takes the rest', () => {
    const mine = text('new', 'a', 'b', 'mine', 'd', 'e', 'f');
    const theirs = text('a', 'b', 'theirs', 'more', 'd', 'e', 'F');
    expect(mergeLines(BASE, mine, theirs)).toEqual({ content: text('new', 'a', 'b', 'mine', 'd', 'e', 'F'), clashes: [{ start: 3, base: ['c\n'], mine: ['mine\n'], theirs: ['theirs\n', 'more\n'] }] });
  });

  it('does not guess the order of two inserts at one place, and keeps an end set by hand at the last line', () => {
    expect(mergeLines('a\nb\n', 'a\nm\nb\n', 'a\nt\nb\n').clashes).toEqual([{ start: 1, base: [], mine: ['m\n'], theirs: ['t\n'] }]);
    expect(mergeLines('a', 'a\n', 'b')).toEqual({ content: 'b\n', clashes: [] });
  });

  it('merges what git merges to the same text, and never clashes where git does not', () => {
    // A fixed sequence, so that a failure comes back on every run.
    let seed = 7;
    const next = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
    const edit = (lines: string[], name: string): string[] =>
      lines.flatMap((line, index) => ({ 0: [`${name}${index}`], 1: [], 2: [line, `${name}+${index}`] })[next(16)] ?? [line]);
    const dir = mkdtempSync(path.join(tmpdir(), 'genara-merge-'));
    let clean = 0;
    let finer = 0;
    try {
      for (let round = 0; round < 100; round += 1) {
        const base = Array.from({ length: 4 + next(14) }, (_, index) => `line ${index}`);
        const [mine, theirs] = [edit(base, 'mine'), edit(base, 'theirs')];
        for (const [name, lines] of Object.entries({ base, mine, theirs })) writeFileSync(path.join(dir, name), text(...lines));
        // Its exit code is the number of clashes.
        const git = Bun.spawnSync(['git', 'merge-file', '-p', path.join(dir, 'mine'), path.join(dir, 'base'), path.join(dir, 'theirs')]);
        const merged = mergeLines(text(...base), text(...mine), text(...theirs));
        if (git.exitCode > 0) {
          if (merged.clashes.length === 0) finer += 1;
          continue;
        }
        expect(merged.clashes).toEqual([]);
        clean += 1;
        expect(merged.content).toBe(git.stdout.toString());
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(clean).toBeGreaterThan(20);
    expect(finer).toBeGreaterThan(5);
  });

  it('takes changes of both sides on neighbouring lines, and leaves the rest of a run alone when one line of it clashes', () => {
    expect(mergeLines(BASE, text('a', 'mine', 'c', 'd', 'e', 'f'), text('a', 'b', 'theirs', 'd', 'e', 'f'))).toEqual({ content: text('a', 'mine', 'theirs', 'd', 'e', 'f'), clashes: [] });
    expect(mergeLines(BASE, text('a', 'b', 'mine', 'd', 'e', 'f'), text('a', 'B', 'C', 'D', 'e', 'f'))).toEqual({ content: text('a', 'B', 'mine', 'D', 'e', 'f'), clashes: [{ start: 2, base: ['c\n'], mine: ['mine\n'], theirs: ['C\n'] }] });
  });

  it('shows clashes on neighbouring lines as one place', () => {
    expect(mergeLines(BASE, text('a', 'm1', 'm2', 'd', 'e', 'f'), text('a', 't1', 't2', 'd', 'e', 'f')).clashes).toEqual([{ start: 1, base: ['b\n', 'c\n'], mine: ['m1\n', 'm2\n'], theirs: ['t1\n', 't2\n'] }]);
  });

  it('keeps empty lines and line breaks set by hand while the render changes the same lines', () => {
    expect(mergeLines(BASE, text('a', '', 'b', '', '', 'c', 'd', 'e', 'f'), text('a', 'B', 'C', 'new', 'd', 'e', 'f'))).toEqual({ content: text('a', '', 'B', 'C', 'new', 'd', 'e', 'f'), clashes: [] });
    const call = 'const row = await find(id, name);\n';
    const broken = 'const row = await find(\n  id,\n  name);\n';
    expect(mergeLines(call, broken, 'const row = await find(id, name, limit);\n')).toEqual({ content: 'const row = await find(\n  id,\n  name, limit);\n', clashes: [] });
    expect(mergeLines(call, broken, call.replace('id, name', 'id,  name'))).toEqual({ content: broken, clashes: [] });
  });

  it('still reports a line whose words both sides changed, also when one of them moved spaces too', () => {
    expect(mergeLines('return find(id);\n', 'return find(\n  id, mine);\n', 'return find(id, theirs);\n').clashes).toHaveLength(1);
  });

  it('never clashes with line breaks and spaces alone, wherever they were set, and loses no word of the render', () => {
    let seed = 11;
    const next = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
    const wordsOf = (value: string): string[] => value.match(/\w+|[^\w\s]/g) ?? [];
    for (let round = 0; round < 300; round += 1) {
      const base = Array.from({ length: 2 + next(12) }, (_, index) => `call${index}(a${next(5)}, b${next(5)});`);
      const mine = base.map((line) => line.replace(/([(,;)]) ?/g, (found) => found + ['', '', '\n', ' ', '\n\n'][next(5)]!));
      const theirs = base.flatMap((line, index) => [[`new${index}(x);`], [], [line, `more${index}(y);`], [line.replace('a', 'z')]][next(12)] ?? [line]);
      const merged = mergeLines(text(...base), text(...mine), text(...theirs));
      expect(merged.clashes).toEqual([]);
      expect(wordsOf(merged.content)).toEqual(wordsOf(text(...theirs)));
    }
  });
});
