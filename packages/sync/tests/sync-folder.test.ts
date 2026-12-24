import { describe, expect, it } from 'bun:test';
import { sha256 } from '@genara-io/plugin-sdk';
import { diffRenders, MemoryStore } from '@genara-io/engine';
import { SPEC_SNAPSHOT_PATH } from '@genara-io/engine';
import { platformSync, syncFolder, type SyncResponse } from '../src/sync-folder';

const OLD = 'export const a = 1;\n';
const NEW = 'export const a = 2;\n';

describe('syncFolder', () => {
  it('sends the last spec, applies the edits, writes a .rej for a clash and moves the base on', async () => {
    const store = new MemoryStore();
    store.write(SPEC_SNAPSHOT_PATH, JSON.stringify({ v: 1 }));
    store.write('a.ts', OLD);
    store.write('b.ts', 'mine\n');
    store.write('genara/tasks/t.md', 'task\n');
    const sent: unknown[] = [];
    const answer: SyncResponse = {
      spec: { v: 2 },
      changeSet: {
        ops: [
          { op: 'edit', path: 'a.ts', expectedSha256: sha256(OLD), edits: [{ search: OLD, replace: NEW }] },
          { op: 'edit', path: 'b.ts', expectedSha256: sha256('theirs\n'), edits: [{ search: 'theirs\n', replace: 'next\n' }] },
          { op: 'delete', path: 'genara/tasks/t.md', expectedSha256: sha256('task\n') },
          { op: 'create', path: SPEC_SNAPSHOT_PATH, content: 'ignored' },
        ],
      },
    };

    const result = await syncFolder({ root: '/p', store, requestSync: async (previous) => (sent.push(previous), answer) });

    expect(sent).toEqual([{ v: 1 }]);
    expect(store.read('a.ts')).toBe(NEW);
    expect(store.read('b.ts')).toBe('mine\n');
    expect(store.read('b.ts.rej')).toContain('+next');
    expect(store.read('genara/tasks/t.md')).toBe('task\n');
    expect(JSON.parse(store.read(SPEC_SNAPSHOT_PATH)!)).toEqual({ v: 2 });
    expect(result).toMatchObject({ written: ['a.ts'], deleted: [], conflicts: ['b.ts'], blocked: false });
  });
});

describe('syncFolder with a class edited by hand', () => {
  const klass = (...methods: string[]) => `export class A {\n${methods.map((name) => `  ${name}() {\n    throw new Error('${name}');\n  }\n`).join('\n')}}\n`;
  const edited = `${klass('one').replace("throw new Error('one');", 'return 1;')}\nfunction help() {\n  if (true) {\n    return;\n  }\n}\n`;
  const sync = (store: MemoryStore, before: string, after: string, previous?: Record<string, string>) =>
    syncFolder({ root: '/p', store, requestSync: async () => ({ spec: {}, changeSet: diffRenders(new Map([['a.ts', before]]), new Map([['a.ts', after]])), ...(previous ? { previous } : {}) }) });

  it('adds a method where the text around it is there twice, and reports the file as merged', async () => {
    const store = new MemoryStore();
    store.write('a.ts', edited);
    const result = await sync(store, klass('one'), klass('one', 'two'), { 'a.ts': klass('one') });
    expect(result).toMatchObject({ written: ['a.ts'], merged: ['a.ts'], conflicts: [] });
    expect(store.read('a.ts.rej')).toBeNull();
    expect(store.read('a.ts')).toContain("    return 1;\n  }\n\n  two() {\n    throw new Error('two');\n  }\n}\n\nfunction help() {");
  });

  it('still writes a .rej when the render changed more than that, or its old state is unknown', async () => {
    for (const [after, previous] of [[klass('two'), { 'a.ts': klass('one') }], [klass('one', 'two'), undefined]] as const) {
      const store = new MemoryStore();
      store.write('a.ts', edited);
      expect((await sync(store, klass('one'), after, previous)).conflicts).toEqual(['a.ts']);
      expect(store.read('a.ts')).toBe(edited);
    }
  });
});

describe('platformSync', () => {
  it('posts the previous spec and the services to the code generator with the token', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ spec: {}, changeSet: { ops: [] } });
    }) as unknown as typeof fetch;
    const request = platformSync({ apiBase: 'https://app.example', token: 'pat', projectId: 'p 1', serviceIds: ['s1'], fetch: fake });

    expect(await request({ v: 1 })).toEqual({ spec: {}, changeSet: { ops: [] } });
    expect(calls[0]!.url).toBe('https://app.example/api/code-generator-service/p%201/sync');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer pat');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ previousSpec: { v: 1 }, serviceIds: ['s1'] });

    await request(undefined);
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ serviceIds: ['s1'] });
  });

  it('fails on a refused sync', async () => {
    const fake = (async () => new Response('no', { status: 403 })) as unknown as typeof fetch;
    await expect(platformSync({ apiBase: 'https://app.example', token: 'pat', projectId: 'p', fetch: fake })(undefined)).rejects.toThrow('answered 403');
  });
});
