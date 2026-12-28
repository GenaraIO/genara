import { describe, expect, it } from 'bun:test';
import { diffRenders, MemoryStore } from '@genara-io/engine';
import { listConflicts, syncFolder } from '../src';
import { fitLines } from '../src/fit-lines';
import { compareLines, fitWords } from '../src/fit-words';

const text = (...lines: string[]): string => lines.map((line) => `${line}\n`).join('');

/** One pull of a file: the old render, the file as it was edited, the new render. */
async function pullFile(file: string, before: string, mine: string, after: string): Promise<{ content: string; conflicts: number }> {
  const store = new MemoryStore({ [file]: mine });
  const changeSet = diffRenders(new Map([[file, before]]), new Map([[file, after]]));
  await syncFolder({ root: '/p', store, format: false, requestSync: async () => ({ spec: {}, changeSet, previous: { [file]: before } }) });
  return { content: store.read(file)!, conflicts: listConflicts(store).length };
}

const typescript = (name: string, from = name): string => `import { ${name} } from './${from}';`;
const python = (name: string, from = name): string => `from .${from} import ${name}`;

describe.each([['a.ts', typescript], ['a.py', python]] as const)('imports a person sorted, in %s', (file, line) => {
  const [a, b, c, d, b2] = [line('a'), line('b'), line('c'), line('d'), line('b2', 'b')];
  const end = ['', 'run()'];
  const check = async (mine: string[], after: string[], expected: string[]): Promise<void> => {
    expect(await pullFile(file, text(a, b, c, ...end), text(...mine, ...end), text(...after, ...end))).toEqual({ content: text(...expected, ...end), conflicts: 0 });
  };

  it('replaces a line wherever it stands, also when a new one comes with it', async () => {
    await check([c, a, b], [a, b2, c], [c, a, b2]);
    await check([c, b, a], [a, b2, c, d], [c, d, b2, a]);
    await check([b, c, a], [line('a1', 'a'), b2, d, c], [b2, d, c, line('a1', 'a')]);
  });

  it('puts a new line behind the one in front of it, also beside a line of their own', async () => {
    await check([c, b, a], [a, d, b, c], [c, b, a, d]);
    await check([a, b, c, line('own')], [a, b, c, d], [a, b, c, d, line('own')]);
  });

  it('removes lines wherever they stand', async () => {
    await check([b, c, a], [c], [c]);
  });

  it('does not write a line again that a person wrote already', async () => {
    await check([d, b, a, c], [a, b, c, d], [d, b, a, c]);
  });

  it('changes only the name in a line that was edited', async () => {
    await check([c, a, line('b, own', 'b')], [a, b2, c], [c, a, line('b2, own', 'b')]);
    await check([c, line('b, own', 'b'), a], [a, line('b, b3', 'b'), c], [c, line('b, b3, own', 'b'), a]);
  });
});

// Each: the empty method as the render writes it, and as a person fills it.
const typescriptMethod = (name: string, body?: string[]): string[] => (body ? [`  async ${name}(id: string): Promise<Row> {`, ...body.map((line) => `    ${line}`), '  }'] : [`  async ${name}(id: string): Promise<Row> {}`]);
const pythonMethod = (name: string, body?: string[]): string[] => (body ? [`    def ${name}(self, key: str) -> Row:`, ...body.map((line) => `        ${line}`)] : [`    def ${name}(self, key: str) -> Row: ...`]);

describe.each([
  ['a.ts', typescriptMethod, 'export class A {', ['}']],
  ['a.py', pythonMethod, 'class A:', []],
] as const)('a new method behind the last one, which a person filled, in %s', (file, method, head, end) => {
  const join = (...methods: string[][]): string[] => methods.flatMap((lines, index) => (index === 0 ? lines : ['', ...lines]));
  const before = text(head, ...join(method('first'), method('last')), ...end);
  const after = text(head, ...join(method('first'), method('last'), method('added')), ...end);

  it.each([
    ['a body', ['return load(1)']],
    ['a body with an empty line', ['row = load(1)', '', 'return row']],
    ['a body that begins with one', ['', 'return load(1)']],
  ])('stands behind %s, not in it', async (_, body) => {
    const mine = join(method('first', ['return load(0)']), method('last', body));
    expect(await pullFile(file, before, text(head, ...mine, ...end), after)).toEqual({ content: text(head, ...join(mine, method('added')), ...end), conflicts: 0 });
  });

  it('stands behind a function of their own too, with one more below the class', async () => {
    const mine = join(method('first', ['return load(0)']), method('last', ['return load(1)']), method('own', ['return load(2)']));
    const below = ['', 'load = 1'];
    const { content, conflicts } = await pullFile(file, before, text(head, ...mine, ...end, ...below), after);
    expect(content).toContain(text(...method('last', ['return load(1)'])));
    expect(content).toContain(text(...method('own', ['return load(2)'])));
    expect([content.split(method('added')[0]!).length, conflicts]).toEqual([2, 0]);
  });
});

describe('fitLines', () => {
  it('puts a line behind one a person edited and did not open', () => {
    const before = text('  readRow(id: string): Row {}', '}');
    const after = text('  readRow(id: string): Row {}', '  added(): void {}', '}');
    const mine = text('  readRow(id: string): Row { return load(id); }', '}');
    expect(fitLines(before, mine, after).mine).toBe(text('  readRow(id: string): Row { return load(id); }', '  added(): void {}', '}'));
  });

  it('gives the render for a file nobody edited, and changes nothing without a change', () => {
    expect(fitLines('a\nb\nb\n', 'a\nb\nb\n', 'a\nb\nx\n')).toEqual({ base: 'a\nb\nx\n', mine: 'a\nb\nx\n' });
    expect(fitLines('a\n', 'own\na\n', 'a\n')).toEqual({ base: 'a\n', mine: 'own\na\n' });
    expect(fitLines('', 'own\n', 'a\n')).toEqual({ base: '', mine: 'own\n' });
  });

  it('takes the neighbours of a line that is there more than once', () => {
    const before = text('class A', '  p = 1', 'class B', '  p = 1');
    expect(fitLines(before, `# own\n${before}`, text('class A', '  p = 1', 'class B', '  p = 2')).mine).toBe(text('# own', 'class A', '  p = 1', 'class B', '  p = 2'));
    expect(fitLines(text('x', 'x'), text('x', 'x', 'x'), text('x', 'y')).mine).toBe(text('x', 'x', 'x'));
  });

  it('leaves a removed function as a whole when a person wrote into it', () => {
    const run = ['def f():', '  x = 1', '  return x'];
    const mine = text('a', 'def f():', '  x = 1', '  x += 1', '  return x', 'b');
    expect(fitLines(text('a', ...run, 'b'), mine, text('a', 'b')).mine).toBe(mine);
  });

  it('leaves a function both added with another body, and a last line without its end that would stand in the middle', () => {
    const mine = text('a', 'def f():', '  return 2', 'b');
    expect(fitLines(text('a', 'b'), mine, text('a', 'def f():', '  return 1', 'b')).mine).toBe(mine);
    expect(fitLines('a\nb\nc', 'c\nb\na\n', 'a\nb\nc\nd').mine).toBe('c\nb\na\n');
  });

  it('takes every change of a sorted file whose lines are there once, and loses no line of a person', () => {
    // A fixed sequence, so a failure is the same on every run.
    let seed = 7;
    const pick = (count: number): number => (seed = (seed * 48271) % 2147483647) % count;
    for (let round = 0; round < 500; round += 1) {
      const base = Array.from({ length: 3 + pick(6) }, (_, index) => `import base${index}`);
      const after = base.flatMap((line) => [[line], [line], [], [`${line}_new`], [line, `import fresh${pick(1000)}_${line.length}${line.at(-1)}`]][pick(5)]!);
      const mine = [...base].sort(() => pick(3) - 1);
      mine.splice(pick(mine.length), 0, 'import own');
      const fitted = fitLines(text(...base), text(...mine), text(...after));
      if (fitted.base === text(...after)) expect(fitted.mine.split('\n').sort()).toEqual(text(...after, 'import own').split('\n').sort());
      expect(fitted.mine).toContain('import own\n');
    }
  });
});

describe('fitWords', () => {
  it('changes a word on its own and keeps the rest of the edited line', () => {
    expect(fitWords('call_orders(a, b)\n', '  call_orders(a, b, c)  # own\n', 'call_bills(a, b)\n')).toBe('  call_bills(a, b, c)  # own\n');
    expect(fitWords('f(a)', '  f(a, b)', 'f(self, a)')).toBe('  f(self, a, b)');
    expect(fitWords('a = 1\n', 'a = 1 # own\n', 'let a = 1\n')).toBe('let a = 1 # own\n');
  });

  it('never takes half a word, nor a word both changed', () => {
    expect(fitWords('dep "1.2.3"', 'dep "1.4.3"', 'dep "1.2.5"')).toBeNull();
    expect(fitWords('return x', 'return z', 'return y')).toBeNull();
  });

  it('leaves two arguments in one place to a person, where the order counts', () => {
    expect(fitWords('call(a)', 'call(a, x)', 'call(a, y)')).toBeNull();
    expect(fitWords('call(a)', 'call(b, c)', 'call(a, y)')).toBeNull();
  });

  it('adds and removes names of an import in whatever order they stand', () => {
    expect(fitWords('from .b import a, b, c', 'from .b import c, b, a, own', 'from .b import a, c, d')).toBe('from .b import c, d, a, own');
    expect(fitWords("import { b, c } from 'x'", "import { c, b } from 'x'", "import { b } from 'x'")).toBe("import { b } from 'x'");
    expect(fitWords("import { b, c } from 'x'", "import { b } from 'x'", "import { b } from 'x'")).toBeNull();
    expect(fitWords("import { b, c } from 'x'", "import { own, b, c } from 'x'", "import { b } from 'x'")).toBe("import { own, b } from 'x'");
    expect(fitWords('import a from b', 'import a, own from b', 'import from b')).toBe('import own from b');
    expect(fitWords('import a from b', 'import a from own', 'import from b')).toBeNull();
    expect(fitWords("import { b, c } from 'x'", "import { b, c as d, own } from 'x'", "import { b, c, e } from 'x'")).toContain('e');
    expect(fitWords('import a, b', 'import a, own, d', 'import a, b, d')).toBe('import a, own, d');
    expect(fitWords('import a, b', 'import b, a, d', 'import a, b, d, e')).toBeNull();
  });

  it('compares lines by their names', () => {
    expect(compareLines('import { b }', 'import { b, x }')).toBeCloseTo(0.8);
    expect(compareLines('{', '}')).toBe(0);
  });
});
