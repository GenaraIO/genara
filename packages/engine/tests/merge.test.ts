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

  it('does not guess the order of two inserts at one place, nor over a last line without its end', () => {
    expect(mergeLines('a\nb\n', 'a\nm\nb\n', 'a\nt\nb\n').clashes).toEqual([{ start: 1, base: [], mine: ['m\n'], theirs: ['t\n'] }]);
    expect(mergeLines('a', 'a\n', 'b').clashes).toHaveLength(1);
  });

  it('agrees with git on what clashes and on the merged text', () => {
    // A fixed sequence, so that a failure comes back on every run.
    let seed = 7;
    const next = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
    const edit = (lines: string[], name: string): string[] =>
      lines.flatMap((line, index) => ({ 0: [`${name}${index}`], 1: [], 2: [line, `${name}+${index}`] })[next(16)] ?? [line]);
    const dir = mkdtempSync(path.join(tmpdir(), 'genara-merge-'));
    let clean = 0;
    try {
      for (let round = 0; round < 100; round += 1) {
        const base = Array.from({ length: 4 + next(14) }, (_, index) => `line ${index}`);
        const [mine, theirs] = [edit(base, 'mine'), edit(base, 'theirs')];
        for (const [name, lines] of Object.entries({ base, mine, theirs })) writeFileSync(path.join(dir, name), text(...lines));
        // Its exit code is the number of clashes.
        const git = Bun.spawnSync(['git', 'merge-file', '-p', path.join(dir, 'mine'), path.join(dir, 'base'), path.join(dir, 'theirs')]);
        const merged = mergeLines(text(...base), text(...mine), text(...theirs));
        expect(merged.clashes.length > 0).toBe(git.exitCode > 0);
        if (git.exitCode > 0) continue;
        clean += 1;
        expect(merged.content).toBe(git.stdout.toString());
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(clean).toBeGreaterThan(20);
  });
});
