import { afterAll, afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { sha256 } from '@genara-io/plugin-sdk';
import { diffRenders, type ChangeOp } from '@genara-io/engine';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CONFLICT_HINT, DiskStore } from '@genara-io/sync';

let answer: { spec: unknown; changeSet: { ops: ChangeOp[] }; previous?: Record<string, string> } = { spec: {}, changeSet: { ops: [] } };
const requests: { path: string; auth: string | null; body: Record<string, unknown> }[] = [];
const fake = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    requests.push({ path: new URL(request.url).pathname, auth: request.headers.get('authorization'), body: (await request.json()) as Record<string, unknown> });
    return Response.json(answer);
  },
});

const env = { ...process.env };
const { confirmFormatCommands, runOnce, runCommand } = await import('../../../services/render-sync/src/run');
const { writeProjectState } = await import('../src/config');

const roots: string[] = [];
const freshRoot = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-run-'));
  roots.push(root);
  return root;
};
const tree = (entries: Record<string, string>) => new Map(Object.entries(entries));
let logs: string[] = [];
let logSpy: ReturnType<typeof spyOn>;

const link = (root: string, state: { projectId: string; serviceIds?: string[] } = { projectId: 'p-1' }): string => {
  writeProjectState(root, state);
  return root;
};

beforeEach(() => {
  requests.length = 0;
  process.env.GENARA_PAT = 'genara_pat_test';
  process.env.GENARA_API_BASE = `http://127.0.0.1:${fake.port}`;
  logs = [];
  logSpy = spyOn(console, 'log').mockImplementation((line: string) => {
    logs.push(line);
  });
});

afterAll(() => {
  fake.stop(true);
});

afterEach(() => {
  process.env = { ...env };
  logSpy.mockRestore();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('runOnce', () => {
  it('first sync: sends no previous spec, writes the creates and the snapshot from the response', async () => {
    const root = link(freshRoot());
    answer = {
      spec: { v: 1 },
      changeSet: {
        ops: [
          { op: 'create', path: 'src/main.ts', content: 'export default 1;\n' },
          { op: 'create', path: '.genara/spec.json', content: '{"v":"normalized"}' },
        ],
      },
    };

    const outcome = await runOnce(root);

    expect(outcome).toEqual({ changed: 1, written: ['src/main.ts'], deleted: [], merged: [], conflicts: [], methods: [], changes: [], log: '.genara/pull.log' });
    expect(requests[0]).toEqual({ path: '/api/code-generator-service/p-1/sync', auth: 'Bearer genara_pat_test', body: {} });
    const store = new DiskStore(root);
    expect(store.read('src/main.ts')).toBe('export default 1;\n');
    expect(store.read('.genara/spec.json')).toBe('{"v":1}');
    expect(logs.at(-1)).toBe('1 changed');
  });

  it('sends the last spec and the linked services, and applies the edits', async () => {
    const root = link(freshRoot(), { projectId: 'p-1', serviceIds: ['s-1'] });
    const store = new DiskStore(root);
    store.write('.genara/spec.json', '{"v":1}');
    store.write('src/a.ts', 'line 1\nline 2\n\nmine\n');
    store.write('src/gone.ts', 'old\n');
    answer = {
      spec: { v: 2 },
      changeSet: diffRenders(
        tree({ 'src/a.ts': 'line 1\nline 2\n', 'src/gone.ts': 'old\n', '.genara/spec.json': '{"v":1}' }),
        tree({ 'src/a.ts': 'line 1\nline two\n', '.genara/spec.json': '{"v":2}' }),
      ),
    };

    expect(await runOnce(root)).toMatchObject({ changed: 2, written: ['src/a.ts'], deleted: ['src/gone.ts'] });

    expect(requests[0]!.body).toEqual({ previousSpec: { v: 1 }, serviceIds: ['s-1'] });
    expect(store.read('src/a.ts')).toBe('line 1\nline two\n\nmine\n');
    expect(store.read('src/gone.ts')).toBeNull();
    expect(store.read('.genara/spec.json')).toBe('{"v":2}');
    expect(logs).toContain('  merged    src/a.ts (your edits kept)');
    expect(logs).not.toContain('  written   src/a.ts');
    expect(logs).toContain('  deleted   src/gone.ts');
  });

  it('dry run: names every file, with the diffs in its log, and leaves the rest of the folder as it was', async () => {
    const root = link(freshRoot());
    const store = new DiskStore(root);
    store.write('.genara/spec.json', '{"v":1}');
    store.write('src/a.ts', 'line 1\nline 2\n\nmine\n');
    store.write('src/clash.ts', 'by hand\n');
    store.write('src/gone.ts', 'old\n');
    store.write('src/open.ts', 'o\n');
    store.write('src/open.ts.rej', 'left by an earlier pull\n');
    const before = tree({ 'src/a.ts': 'line 1\nline 2\n', 'src/clash.ts': 'x\n', 'src/gone.ts': 'old\n' });
    const after = tree({ 'src/a.ts': 'line 1\nline two\n', 'src/clash.ts': 'y\n', 'src/new.ts': 'new\n' });
    answer = { spec: { v: 2 }, changeSet: diffRenders(before, after), previous: Object.fromEntries(before) };
    const readAll = () => Object.fromEntries(store.list().filter((file) => !['.genara/.gitignore', '.genara/dry-run.log', '.genara/dry-run.diff'].includes(file)).map((file) => [file, store.read(file)]));
    const files = readAll();

    const outcome = await runOnce(root, { dryRun: true });

    expect(readAll()).toEqual(files);
    expect(outcome).toMatchObject({ changed: 3, deleted: ['src/gone.ts'], merged: ['src/a.ts'], conflicts: ['src/clash.ts', 'src/open.ts'], dryRun: true });
    expect(outcome.diffs!.map(({ path: file, clash }) => [file, clash])).toEqual([['src/a.ts', false], ['src/clash.ts', true]]);
    const text = `${logs.join('\n')}\n${store.read('.genara/dry-run.diff')}`;
    for (const line of ['  would add       src/new.ts', '  would delete    src/gone.ts', '  would merge     src/a.ts +1 -1 (your edits kept)', '  would conflict  src/clash.ts (your version would stay)', '  conflict        src/open.ts (open since an earlier pull, see src/open.ts.rej)', '-line 2\n+line two', '-by hand\n+y']) expect(text).toContain(line);
    expect(text).not.toContain('genara conflicts lists them');
    expect(logs.join('\n')).not.toContain('+line two');
    expect(logs.slice(-2)).toEqual(['3 would change, 2 conflict(s) (--dry-run)', 'diffs: .genara/dry-run.diff']);

    // The real pull then does what the dry run said.
    const { dryRun, diffs, ...said } = outcome;
    expect(await runOnce(root)).toEqual({ ...said, log: '.genara/pull.log', diff: '.genara/pull.diff' });
  });

  it('dry run without a change says so', async () => {
    answer = { spec: {}, changeSet: { ops: [] } };
    expect(await runOnce(link(freshRoot()), { dryRun: true })).toEqual({ changed: 0, written: [], deleted: [], merged: [], conflicts: [], methods: [], changes: [], log: '.genara/dry-run.log', dryRun: true, diffs: [] });
    expect(logs.at(-1)).toBe('nothing would change (--dry-run)');
  });

  // The base moves on even so: the .rej keeps what did not apply.
  it('writes a .rej next to a conflicting file and still advances the snapshot', async () => {
    const root = link(freshRoot());
    const store = new DiskStore(root);
    store.write('.genara/spec.json', 'not json');
    store.write('src/a.ts', 'rewritten by hand\n');
    answer = {
      spec: { v: 2 },
      changeSet: {
        ops: [
          { op: 'edit', path: 'src/a.ts', expectedSha256: sha256('x\n'), edits: [{ search: 'x\n', replace: 'y\n' }] },
          { op: 'rename', from: '.genara/spec.json', to: '.genara/old.json', expectedSha256: 'h' },
          { op: 'rename', from: 'src/b.ts', to: 'src/c.ts', expectedSha256: 'h' },
        ],
      },
    };

    expect(await runOnce(root)).toMatchObject({ changed: 0, conflicts: ['src/a.ts', 'src/b.ts'] });

    expect(requests[0]!.body.previousSpec).toBeUndefined();
    expect(store.read('src/a.ts')).toBe('rewritten by hand\n');
    expect(store.read('src/a.ts.rej')).toContain('-x\n+y');
    expect(store.read('src/b.ts.rej')).toBe('renamed upstream: src/b.ts -> src/c.ts\n');
    expect(store.read('.genara/spec.json')).toBe('{"v":2}');
    expect(logs).toContain('  conflict  src/a.ts (see src/a.ts.rej)');
    expect(logs.at(-2)).toBe('nothing changed, 2 conflict(s)');
    expect(logs.at(-1)).toBe(CONFLICT_HINT);
  });

  // A second run with nothing new must not read as clean while the first one's .rej is unmerged.
  it('keeps an earlier .rej open: the next run still ends in the conflict error until it is deleted', async () => {
    const root = link(freshRoot());
    const store = new DiskStore(root);
    store.write('src/a.ts', 'mine\n');
    store.write('src/a.ts.rej', '-x\n+y\n');
    answer = { spec: {}, changeSet: { ops: [] } };

    await expect(runCommand(root)).rejects.toMatchObject({ code: 'conflict', exit: 4 });
    expect(logs).toContain('  conflict  src/a.ts (see src/a.ts.rej)');
    expect(logs).toContain('nothing changed, 1 conflict(s)');

    store.remove('src/a.ts.rej');
    expect(await runCommand(root)).toMatchObject({ conflicts: [] });
  });

  it('runCommand runs one sync', async () => {
    answer = { spec: {}, changeSet: { ops: [] } };

    await runCommand(link(freshRoot()));

    expect(requests).toHaveLength(1);
  });

  it('runCommand ends a run with conflicts in the conflict error', async () => {
    const root = link(freshRoot());
    new DiskStore(root).write('src/a.ts', 'by hand\n');
    answer = { spec: {}, changeSet: { ops: [{ op: 'edit', path: 'src/a.ts', expectedSha256: sha256('x\n'), edits: [{ search: 'x\n', replace: 'y\n' }] }] } };

    await expect(runCommand(root)).rejects.toMatchObject({ code: 'conflict', exit: 4 });
  });

  it('answers not logged in without calling the platform', async () => {
    delete process.env.GENARA_PAT;
    process.env.GENARA_CREDENTIALS_FILE = path.join(freshRoot(), 'none.json');

    await expect(runOnce(link(freshRoot()))).rejects.toMatchObject({ code: 'not_logged_in', exit: 3 });
    expect(requests).toHaveLength(0);
  });
});

describe('runOnce with a formatter', () => {
  it('keeps the unformatted render and says when the declared formatter is not installed', async () => {
    const root = link(freshRoot());
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ devDependencies: { prettier: '^3.4.2' } }));
    answer = { spec: { v: 1 }, changeSet: { ops: [{ op: 'create', path: 'src/main.ts', content: 'export default 1;\n' }] } };

    await runOnce(root);

    const store = new DiskStore(root);
    expect(store.read('.genara/render/src/main.ts')).toBe('export default 1;\n');
    expect(logs.at(-1)).toBe('hint: ./package.json declares prettier, but it is not installed; synced files stay unformatted until `bun install` runs there.');
  });
});

describe('format commands', () => {
  const linkWithFormat = (root: string): string => {
    writeFileSync(path.join(root, '.genara', 'project.json'), JSON.stringify({ projectId: 'p-1', format: [{ files: '**/*.py', command: ['tr', 'a-z', 'A-Z'] }] }));
    process.env.GENARA_TRUST_FILE = path.join(root, 'trusted.json');
    return root;
  };

  it('formats with the project command once it is allowed, and asks nobody when nobody can answer', async () => {
    const root = linkWithFormat(link(freshRoot()));
    answer = { spec: { v: 1 }, changeSet: { ops: [{ op: 'create', path: 'app/main.py', content: 'x = 1\n' }] } };

    await confirmFormatCommands(root);
    await runOnce(root);
    expect(new DiskStore(root).read('app/main.py')).toBe('x = 1\n');
    expect(logs.at(-1)).toContain('has not allowed');

    let asked = 0;
    await confirmFormatCommands(root, async () => (asked++, false));
    await confirmFormatCommands(root, async () => (asked++, true));
    await confirmFormatCommands(root, async () => (asked++, true));
    expect(asked).toBe(2);

    answer = { spec: { v: 2 }, changeSet: { ops: [{ op: 'create', path: 'app/other.py', content: 'y = 2\n' }] } };
    await runOnce(root);
    expect(new DiskStore(root).read('app/other.py')).toBe('Y = 2\n');
  });
});

describe('formatSyncResult', () => {
  it('ends with the conflict hint when files conflict, and without it otherwise', async () => {
    const { formatSyncResult } = await import('../src/sync/render');
    const base = { ok: false, written: [], deleted: [], merged: [], logs: {}, errors: [], serviceIds: [] };
    expect(formatSyncResult({ ...base, conflicts: ['a.ts'] }).at(-1)).toBe(CONFLICT_HINT);
    expect(formatSyncResult({ ...base, ok: true, conflicts: [] })).toEqual(['nothing changed']);
    // A merged file is listed once, as merged.
    expect(formatSyncResult({ ...base, ok: true, conflicts: [], written: ['a.ts', 'b.ts'], merged: ['a.ts'] })).toEqual([
      '  written   b.ts',
      '  merged    a.ts (your edits kept)',
      '2 changed',
    ]);
    expect(formatSyncResult({ ...base, ok: true, conflicts: [], hints: ['hint: x'] }).at(-1)).toBe('hint: x');
  });
});

describe('render warnings', () => {
  it('puts what the plugins warned about first and formats one line per warning', async () => {
    const { formatWarnings, putWarningsFirst } = await import('../src/sync/render');
    const shown = putWarningsFirst({ ok: true, logs: { 'genara/nestjs': ['info: 2 module(s)', 'warn: 0 route(s) reachable'] } });
    expect(Object.keys(shown)).toEqual(['warnings', 'ok', 'logs']);
    expect(shown.warnings).toEqual([{ plugin: 'genara/nestjs', message: '0 route(s) reachable' }]);
    expect(formatWarnings(shown.warnings)).toEqual(['warning genara/nestjs: 0 route(s) reachable']);
  });

  it('puts the warnings of the model before those of the plugins, a model warning without a plugin name', async () => {
    const { formatWarnings, putWarningsFirst } = await import('../src/sync/render');
    const shown = putWarningsFirst({ ok: true, warnings: [{ message: 'database library is connected to no service' }], logs: { 'genara/prisma': ['warn: x'] } });
    expect(Object.keys(shown)).toEqual(['warnings', 'ok', 'logs']);
    expect(formatWarnings(shown.warnings)).toEqual(['warning: database library is connected to no service', 'warning genara/prisma: x']);
  });
});
