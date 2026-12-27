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

  it('keeps the imports both sides added at one place, each line once', () => {
    const add = (...lines: string[]): string => text('import { a } from "./a";', ...lines, 'b();');
    const [core, dto] = ["import { callCore } from '../core';", "import type { Dto } from '../dto';"];
    expect(mergeLines(add(), add(core), add(dto))).toEqual({ content: add(core, dto), clashes: [] });
    expect(mergeLines(add(), add(core), add(core, dto))).toEqual({ content: add(core, dto), clashes: [] });
    expect(mergeLines(add(), add('from app.core import call'), add('from app.dto import Dto, Page'))).toEqual({ content: add('from app.core import call', 'from app.dto import Dto, Page'), clashes: [] });
    expect(mergeLines(add(), add('import com.shop.Core;'), add('import com.shop.Dto;')).clashes).toEqual([]);
    // One name from two places, the start of a longer import, or anything beside the imports: a person settles it.
    expect(mergeLines(add(), add("import { Dto } from './mine';"), add(dto)).clashes).toHaveLength(1);
    expect(mergeLines(add(), add('import com.shop.Dto;'), add('import com.other.Dto;')).clashes).toHaveLength(1);
    expect(mergeLines(add(), add('import {', '  callCore,', "} from '../core';"), add(dto)).clashes).toHaveLength(1);
    expect(mergeLines(add(), add(core, 'start();'), add(dto)).clashes).toHaveLength(1);
  });

  it('keeps a body written into an empty block whose signature the render changed', () => {
    const base = text('class A {', '  async get(id: string): Promise<B> {}', '', '  async list(): Promise<B[]> {}', '}');
    const mine = base.replace('Promise<B> {}', 'Promise<B> {\n    return this.find(id);\n  }');
    const wider = base.replace('get(id: string)', 'get(id: string, query: Q)');
    expect(mergeLines(base, mine, wider)).toEqual({ content: mine.replace('get(id: string)', 'get(id: string, query: Q)'), clashes: [] });
    const wrapped = base.replace('get(id: string)', 'get(\n    id: string,\n    query: Q,\n  )');
    expect(mergeLines(base, mine, wrapped)).toEqual({ content: mine.replace('get(id: string)', 'get(\n    id: string,\n    query: Q,\n  )'), clashes: [] });
    // Both changed the signature, or the render filled the block itself: that is for a person to settle.
    expect(mergeLines(base, mine.replace('get(id', 'fetch(id'), wider).clashes).toHaveLength(1);
    expect(mergeLines(base, mine, base.replace('Promise<B> {}', 'Promise<B> {\n    return load(id);\n  }')).clashes).toHaveLength(1);
    // The render put another empty method right behind it: which one was filled is not to be guessed.
    expect(mergeLines(base, mine, wider.replace('Q): Promise<B> {}', 'Q): Promise<B> {}\n  async count(): Promise<number> {}')).clashes).toHaveLength(1);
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

  it('keeps a body written in place of a placeholder when the render leaves the method empty', () => {
    const doc = ['/**', ' * `list`: list them', ' * Your code goes here; the render keeps your edits.', ' */'];
    const head = 'export async function list(args: ListArgs): Promise<void> {';
    const before = text(...doc, head, '  void args;', '  throw new Error("list is not implemented yet");', '}', '', 'export function setup(program: Command): void {', '  void program;', '}');
    const mine = text('const helper = 1;', '', ...doc, head, '  console.log(helper);', '}', '', 'export function setup(program: Command): void {', '  void program;', '}');
    const theirs = text('/** `list`: list them */', `${head}}`, '', 'export function setup(program: Command): void {}');
    expect(mergeLines(before, mine, theirs)).toEqual({
      content: text('const helper = 1;', '', '/** `list`: list them */', head, '  console.log(helper);', '}', '', 'export function setup(program: Command): void {}'),
      clashes: [],
    });
    expect(mergeLines(before, before, theirs)).toEqual({ content: theirs, clashes: [] });
    // A refusal of their own stays.
    const own = before.replace('list is not implemented yet', 'not implemented on Windows');
    expect(mergeLines(before, own, theirs).content).toContain('not implemented on Windows');
  });

  it('keeps each of several filled methods, and empties those still holding their placeholder', () => {
    const method = (name: string, ...body: string[]): string[] => [`  ${name}(id: string): Promise<Book> {`, ...body.map((line) => `    ${line}`), '  }'];
    const stub = (name: string): string[] => method(name, `throw new NotImplementedException('GET /${name}');`);
    const merged = mergeLines(text(...stub('a'), ...stub('b'), ...stub('c')), text(...method('a', 'return this.a;'), ...method('b', 'return this.b;'), ...stub('c')), text('  a(id: string): Promise<Book> {}', '  b(id: string): Promise<Book> {}', '  c(id: string): Promise<Book> {}'));
    expect(merged).toEqual({ content: text(...method('a', 'return this.a;'), ...method('b', 'return this.b;'), '  c(id: string): Promise<Book> {}'), clashes: [] });
  });

  it('keeps the code written in place of a placeholder line the render drops, as in Go and Python', () => {
    expect(mergeLines(text('a', '\twriteProblem(c, http.StatusNotImplemented)', '}'), text('a', '\tc.JSON(200, x)', '}'), text('a', '}'))).toEqual({ content: text('a', '\tc.JSON(200, x)', '}'), clashes: [] });
    expect(mergeLines(text('a', '    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED)'), text('a', '    return x'), text('a')).clashes).toEqual([]);
  });

  it('still reports a change to generated code the render drops', () => {
    expect(mergeLines(text('a', 'send(1);', 'z'), text('a', 'send(2);', 'z'), text('a', 'z')).clashes).toHaveLength(1);
  });
});
