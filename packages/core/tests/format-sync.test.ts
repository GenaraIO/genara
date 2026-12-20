import { describe, expect, it } from 'bun:test';
import { sha256 } from '@genara-io/plugin-sdk';
import { applyChangeSet, diffRenders, MemoryStore, type ChangeOp, type FileStore } from '@genara-io/engine';
import { formatChangeSet, formatHints, RENDER_COPY_DIR, writeRenderCopies } from '../src/sync/format-sync';
import { pickFormatter, type FormatterLookup } from '../src/sync/formatter';

// Stands in for prettier or biome. Matches a line break not followed by an empty line, `}` or the end, and indents that line by two spaces.
const indent = async (text: string) => text.replace(/\n(?!\n|}|$)/g, '\n  ');
const withFormatter = (format: (text: string) => Promise<string | null> = indent) => (): FormatterLookup => ({ formatter: { name: 'prettier', dir: '.', format } });
const without = (): FormatterLookup => ({});

const FILE = 'services/orders/src/orders.controller.ts';
const OLD = 'export class A {\nlist() {}\n}\n';
const NEW = 'export class A {\nlist() {}\nadd() {}\n}\n';

const storeWith = (files: Record<string, string>): FileStore => {
  const store = new MemoryStore();
  for (const [file, content] of Object.entries(files)) store.write(file, content);
  return store;
};

const buildEdit = (before: string, after: string): ChangeOp => diffRenders(new Map([[FILE, before]]), new Map([[FILE, after]])).ops[0]!;

/** Runs the formatted change set against the store, as applyDiff does. */
const applyTo = (store: FileStore, ops: ChangeOp[]) => {
  const current = store.read(FILE);
  const result = applyChangeSet(new Map(current === null ? [] : [[FILE, current]]), { ops });
  const next = result.files.get(FILE);
  if (next !== undefined) store.write(FILE, next);
  return result;
};

describe('formatChangeSet', () => {
  it('formats a created file and keeps the render unformatted beside it', async () => {
    const store = storeWith({});
    const result = await formatChangeSet('/p', store, { ops: [{ op: 'create', path: FILE, content: OLD }] }, withFormatter());

    expect(result.changeSet.ops).toEqual([{ op: 'create', path: FILE, content: await indent(OLD) }]);
    expect(result.copies.get(FILE)).toBe(OLD);
  });

  it('applies a later change to the formatted file without a conflict', async () => {
    const store = storeWith({ [FILE]: await indent(OLD), [`${RENDER_COPY_DIR}${FILE}`]: OLD });
    const result = await formatChangeSet('/p', store, { ops: [buildEdit(OLD, NEW)] }, withFormatter());
    const applied = applyTo(store, result.changeSet.ops);

    expect(applied.conflicts).toEqual([]);
    expect(applied.drifted).toEqual([]);
    expect(store.read(FILE)).toBe(await indent(NEW));
    expect(result.copies.get(FILE)).toBe(NEW);
  });

  it('starts from the server old render when no copy is kept, as in a fresh clone', async () => {
    const store = storeWith({ [FILE]: `// mine\n${await indent(OLD)}` });
    const result = await formatChangeSet('/p', store, { ops: [buildEdit(OLD, NEW)] }, withFormatter(), undefined, new Map([[FILE, OLD]]));
    const applied = applyTo(store, result.changeSet.ops);

    expect(applied.conflicts).toEqual([]);
    expect(store.read(FILE)).toBe(`// mine\n${await indent(NEW)}`);
    expect(result.copies.get(FILE)).toBe(NEW);
  });

  it('takes the server old render over a stale kept copy', async () => {
    const store = storeWith({ [FILE]: await indent(OLD), [`${RENDER_COPY_DIR}${FILE}`]: 'stale\n' });
    const result = await formatChangeSet('/p', store, { ops: [buildEdit(OLD, NEW)] }, withFormatter(), undefined, new Map([[FILE, OLD]]));
    const applied = applyTo(store, result.changeSet.ops);

    expect(applied.conflicts).toEqual([]);
    expect(store.read(FILE)).toBe(await indent(NEW));
  });

  it('deletes a formatted file without a kept copy, from the server old render', async () => {
    const store = storeWith({ [FILE]: await indent(OLD) });
    const result = await formatChangeSet('/p', store, { ops: [{ op: 'delete', path: FILE, expectedSha256: sha256(OLD) }] }, withFormatter(), undefined, new Map([[FILE, OLD]]));
    const applied = applyChangeSet(new Map([[FILE, store.read(FILE)!]]), result.changeSet);

    expect(applied.conflicts).toEqual([]);
    expect(applied.files.has(FILE)).toBe(false);
  });

  it('keeps a hand edit of the formatted file outside the change', async () => {
    const edited = `// mine\n${await indent(OLD)}`;
    const store = storeWith({ [FILE]: edited, [`${RENDER_COPY_DIR}${FILE}`]: OLD });
    const result = await formatChangeSet('/p', store, { ops: [buildEdit(OLD, NEW)] }, withFormatter());
    const applied = applyTo(store, result.changeSet.ops);

    expect(applied.conflicts).toEqual([]);
    expect(applied.drifted).toEqual([FILE]);
    expect(store.read(FILE)).toBe(`// mine\n${await indent(NEW)}`);
  });

  it('formats a file that was never formatted, taking the unchanged file as the old render', async () => {
    const store = storeWith({ [FILE]: OLD });
    const result = await formatChangeSet('/p', store, { ops: [buildEdit(OLD, NEW)] }, withFormatter());
    applyTo(store, result.changeSet.ops);

    expect(store.read(FILE)).toBe(await indent(NEW));
    expect(result.copies.get(FILE)).toBe(NEW);
  });

  it('drops the change when formatting makes old and new the same', async () => {
    const store = storeWith({ [FILE]: 'same\n', [`${RENDER_COPY_DIR}${FILE}`]: 'x\n' });
    const result = await formatChangeSet('/p', store, { ops: [buildEdit('x\n', 'x \n')] }, withFormatter(async () => 'same\n'));

    expect(result.changeSet.ops).toEqual([]);
  });

  it('passes the edit on as it is when there is no old render to start from', async () => {
    const op = buildEdit(OLD, NEW);
    const store = storeWith({ [FILE]: `// mine\n${OLD}` });
    const result = await formatChangeSet('/p', store, { ops: [op] }, withFormatter());

    expect(result.changeSet.ops).toEqual([op]);
    expect(result.copies.get(FILE)).toBeNull();
  });

  it('drops a kept render the edit does not fit, and passes the edit on', async () => {
    const op = buildEdit(OLD, NEW);
    const store = storeWith({ [FILE]: OLD, [`${RENDER_COPY_DIR}${FILE}`]: 'something else\n' });
    const result = await formatChangeSet('/p', store, { ops: [op] }, withFormatter());

    expect(result.changeSet.ops).toEqual([op]);
    expect(result.copies.get(FILE)).toBeNull();
  });

  it('passes the edit on when the formatter cannot read the text', async () => {
    const op = buildEdit(OLD, NEW);
    const store = storeWith({ [FILE]: OLD, [`${RENDER_COPY_DIR}${FILE}`]: OLD });
    const result = await formatChangeSet('/p', store, { ops: [op] }, withFormatter(async () => null));

    expect(result.changeSet.ops).toEqual([op]);
    expect(result.copies.get(FILE)).toBe(NEW);
  });

  it('deletes a formatted file without calling it modified', async () => {
    const store = storeWith({ [FILE]: await indent(OLD), [`${RENDER_COPY_DIR}${FILE}`]: OLD });
    const result = await formatChangeSet('/p', store, { ops: [{ op: 'delete', path: FILE, expectedSha256: sha256(OLD) }] }, withFormatter());

    expect(result.changeSet.ops).toEqual([{ op: 'delete', path: FILE, expectedSha256: sha256(await indent(OLD)) }]);
    expect(result.copies.get(FILE)).toBeNull();
  });

  it('keeps the expected hash of a delete it cannot format', async () => {
    const op: ChangeOp = { op: 'delete', path: FILE, expectedSha256: sha256(OLD) };
    const result = await formatChangeSet('/p', storeWith({ [FILE]: `// mine\n${OLD}` }), { ops: [op] }, without);

    expect(result.changeSet.ops).toEqual([op]);
  });

  it('re-creates a formatted file over its formatted old version', async () => {
    const store = storeWith({ [FILE]: await indent(OLD), [`${RENDER_COPY_DIR}${FILE}`]: OLD });
    const result = await formatChangeSet('/p', store, { ops: [{ op: 'create', path: FILE, content: NEW, expectedSha256: sha256(OLD) }] }, withFormatter());

    expect(result.changeSet.ops).toEqual([{ op: 'create', path: FILE, content: await indent(NEW), expectedSha256: sha256(await indent(OLD)) }]);
  });

  it('moves the kept render with a rename, and a later edit of the new path starts from it', async () => {
    const to = 'services/billing/src/billing.controller.ts';
    const store = storeWith({ [FILE]: await indent(OLD), [`${RENDER_COPY_DIR}${FILE}`]: OLD });
    const rename: ChangeOp = { op: 'rename', from: FILE, to, expectedSha256: sha256(OLD) };
    const edit = diffRenders(new Map([[to, OLD]]), new Map([[to, NEW]])).ops[0]!;
    const result = await formatChangeSet('/p', store, { ops: [rename, edit] }, withFormatter());

    expect(result.copies.get(FILE)).toBeNull();
    expect(result.copies.get(to)).toBe(NEW);
  });

  it('renames without a kept render', async () => {
    const rename: ChangeOp = { op: 'rename', from: FILE, to: 'b.ts', expectedSha256: sha256(OLD) };
    const result = await formatChangeSet('/p', storeWith({ [FILE]: OLD }), { ops: [rename] }, without);

    expect(result.changeSet.ops).toEqual([rename]);
    expect(result.copies.has('b.ts')).toBe(false);
  });

  it('changes nothing about the edits without a formatter, but still keeps the render', async () => {
    const op = buildEdit(OLD, NEW);
    const result = await formatChangeSet('/p', storeWith({ [FILE]: OLD }), { ops: [op] }, without);

    expect(result.changeSet.ops).toEqual([op]);
    expect(result.copies.get(FILE)).toBe(NEW);
  });

  it('names each formatter that is declared but not installed once', async () => {
    const missing = (): FormatterLookup => ({ missing: { name: 'biome', dir: 'services/orders' } });
    const result = await formatChangeSet('/p', storeWith({}), { ops: [{ op: 'create', path: 'a.ts', content: 'a' }, { op: 'create', path: 'b.ts', content: 'b' }] }, missing);

    expect(result.missing).toEqual([{ name: 'biome', dir: 'services/orders' }]);
    expect(formatHints(result)).toEqual([
      'hint: services/orders/package.json declares biome, but it is not installed; synced files stay unformatted until `bun install` runs there.',
    ]);
  });

  it('runs allowed format commands and names each one that failed', async () => {
    const setup = { declared: [{ files: '**/*.py', command: ['tr', 'a-z', 'A-Z'] }, { files: '**/*.go', command: ['sh', '-c', 'exit 2'] }], allowed: true };
    const ops: ChangeOp[] = [{ op: 'create', path: 'app/main.py', content: 'x = 1\n' }, { op: 'create', path: 'cmd/main.go', content: 'package main\n' }];
    const result = await formatChangeSet(process.cwd(), storeWith({}), { ops }, pickFormatter, setup);

    expect(result.changeSet.ops).toEqual([{ op: 'create', path: 'app/main.py', content: 'X = 1\n' }, ops[1]!]);
    expect(result.blocked).toBe(false);
    expect(formatHints(result)).toEqual(['hint: format command sh -c exit 2 exited with 2; those files stay unformatted.']);
  });

  it('leaves files to prettier or biome while the format commands are not allowed, and says so', async () => {
    const setup = { declared: [{ files: '**/*.py', command: ['tr', 'a-z', 'A-Z'] }], allowed: false };
    const op: ChangeOp = { op: 'create', path: 'app/main.py', content: 'x = 1\n' };
    const result = await formatChangeSet(process.cwd(), storeWith({}), { ops: [op] }, pickFormatter, setup);

    expect(result.changeSet.ops).toEqual([op]);
    expect(formatHints(result)).toEqual(['hint: .genara/project.json names format commands this computer has not allowed; run `genara run` in a terminal to allow them, or pass --yes.']);
  });
});

describe('writeRenderCopies', () => {
  it('writes and removes the kept render', () => {
    const store = storeWith({ [`${RENDER_COPY_DIR}gone.ts`]: 'old' });
    writeRenderCopies(store, new Map<string, string | null>([['kept.ts', 'new'], ['gone.ts', null]]));

    expect(store.read(`${RENDER_COPY_DIR}kept.ts`)).toBe('new');
    expect(store.read(`${RENDER_COPY_DIR}gone.ts`)).toBeNull();
  });
});
