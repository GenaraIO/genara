import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { writeProjectState } from '../../../packages/core/src/config';
import { listDataLosses, pickPlanExit, runLocalOnce, type RunOutcome } from '../src/run';
import { describeLocalProject } from '../src/watch';

// A local project pulls through local-workspace, which renders it from the local database; the lines are those of a cloud pull.
const roots: string[] = [];
const localRoot = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-local-pull-'));
  writeProjectState(root, { projectId: 'p-local', backend: 'local' });
  roots.push(root);
  return root;
};

const answer = (fields: Record<string, unknown> = {}) => ({ ok: true, written: ['a.ts', 'b.ts'], deleted: ['old.ts'], merged: ['b.ts'], conflicts: [], errors: [], logs: { 'genara/nestjs': ['info: 1 module', 'warn: no route'] }, hints: [], ...fields });

async function capture(run: () => Promise<unknown>): Promise<{ lines: string[]; result?: unknown; error?: unknown }> {
  const log = spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    const result = await run();
    return { lines: log.mock.calls.map((call) => String(call[0])), result };
  } catch (error) {
    return { lines: log.mock.calls.map((call) => String(call[0])), error };
  } finally {
    log.mockRestore();
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('a pull of a local project', () => {
  it('asks local-workspace for the render of the folder project and prints it as a cloud pull', async () => {
    const asked: string[] = [];
    const root = localRoot();
    const { lines, result } = await capture(() => runLocalOnce(root, async (projectId) => (asked.push(projectId), { code: 0, answer: answer() })));
    expect(asked).toEqual(['p-local']);
    expect(lines).toEqual(['  written   a.ts', '  deleted   old.ts', '  merged    b.ts (your edits kept)', '3 changed', '1 warning to read: .genara/pull.log']);
    expect(readFileSync(path.join(root, '.genara/pull.log'), 'utf8')).toContain('== warnings\nwarning genara/nestjs: no route\n\n== notes\ngenara/nestjs: info: 1 module\n');
    expect(result).toEqual({ changed: 3, written: ['a.ts', 'b.ts'], deleted: ['old.ts'], merged: ['b.ts'], conflicts: [], methods: [], changes: [], log: '.genara/pull.log' });
  });

  it('says how many lines changed in each file; the notes and each warning once are in the log, the lines only in the files', async () => {
    const root = localRoot();
    const changes = [
      { path: 'b.ts', added: 2, removed: 1, diff: '--- a/b.ts\n+++ b/b.ts\n@@ -1 +1,2 @@\n-b\n+B\n+C\n' },
      { path: 'c.ts', added: 0, removed: 3, diff: '--- a/c.ts\n+++ b/c.ts\n' },
    ];
    const warnings = [{ message: '2 connections not yet documented by a flow.', isNote: true }];
    const fields = { written: ['a.ts', 'b.ts', 'c.ts'], changes, warnings, logs: { 'genara/nestjs': ['info: 1 module', 'warn: no route', 'warn: no route'] } };
    // An earlier version left the changed lines there: they go, for no pull renews them.
    mkdirSync(path.join(root, '.genara'), { recursive: true });
    writeFileSync(path.join(root, '.genara/pull.diff'), '-b\n');
    const { lines, result } = await capture(() => runLocalOnce(root, async () => ({ code: 0, answer: answer(fields) })));
    expect(lines).toEqual(['  new       a.ts', '  written   c.ts -3', '  deleted   old.ts', '  merged    b.ts +2 -1 (your edits kept)', '4 changed', '1 warning to read: .genara/pull.log']);
    expect(result).toMatchObject({ changes: [{ path: 'b.ts', added: 2, removed: 1 }, { path: 'c.ts', added: 0, removed: 3 }] });
    expect(JSON.stringify(result)).not.toContain('+++');
    expect(readFileSync(path.join(root, '.genara/pull.log'), 'utf8').split('\n').slice(1)).toEqual([
      '', '== warnings', 'warning genara/nestjs: no route',
      '', '== notes', '2 connections not yet documented by a flow.', 'genara/nestjs: info: 1 module', '',
    ]);
    expect(existsSync(path.join(root, '.genara/pull.diff'))).toBe(false);
  });

  it('a pull that changes nothing and has no warning points to no file', async () => {
    const { lines } = await capture(() => runLocalOnce(localRoot(), async () => ({ code: 0, answer: answer({ written: [], deleted: [], merged: [], logs: {} }) })));
    expect(lines).toEqual(['nothing changed']);
  });

  it('asks for the plan in a dry run and prints it as a cloud dry run', async () => {
    const asked: boolean[] = [];
    const diffs = [{ path: 'b.ts', clash: false, diff: '--- a/b.ts\n+++ b/b.ts\n@@ -1,1 +1,1 @@\n-b\n+B\n' }];
    const root = localRoot();
    const { lines, result } = await capture(() => runLocalOnce(root, async (_projectId, dryRun) => (asked.push(dryRun), { code: 0, answer: answer({ logs: {}, diffs }) }), { dryRun: true }));
    expect(asked).toEqual([true]);
    expect(lines).toEqual(['  would write     a.ts', '  would delete    old.ts', '  would merge     b.ts (your edits kept)', '3 would change (--dry-run)']);
    expect(result).toMatchObject({ changed: 3, dryRun: true, diffs });
    expect(existsSync(path.join(root, '.genara/pull.log'))).toBe(false);
    // An older local-workspace sends no diffs.
    const older = await capture(() => runLocalOnce(localRoot(), async () => ({ code: 0, answer: answer({ logs: {} }) }), { dryRun: true }));
    expect(older.result).toMatchObject({ dryRun: true, diffs: [] });
    // The exit code alone says whether a pull has something to do.
    const exitOf = (changed: number, conflicts: string[]): number => pickPlanExit({ ...(result as RunOutcome), changed, conflicts });
    expect([exitOf(3, []), exitOf(0, ['a.ts']), exitOf(0, [])]).toEqual([6, 6, 0]);
  });

  it('lists the files of a render with conflicts, and fails a render that failed with what it said', async () => {
    const conflicted = await capture(() => runLocalOnce(localRoot(), async () => ({ code: 3, answer: answer({ ok: false, conflicts: ['a.ts'] }) })));
    expect(conflicted.result).toMatchObject({ conflicts: ['a.ts'] });
    expect(conflicted.lines).toContain('  conflict  a.ts (see a.ts.rej)');
    const failed = await capture(() => runLocalOnce(localRoot(), async () => ({ code: 1, answer: answer({ ok: false, written: [], deleted: [], merged: [], errors: ['genara/nestjs@9.9.9: not found'] }) })));
    expect(failed.error).toMatchObject({ code: 'render_failed', message: 'genara/nestjs@9.9.9: not found' });
    const silent = await capture(() => runLocalOnce(localRoot(), async () => ({ code: 1, answer: null })));
    expect(silent.error).toMatchObject({ code: 'render_failed' });
  });
});

describe('listDataLosses', () => {
  it('names what a new migration drops, and stays silent for every other file', () => {
    const loss = 'You are about to drop the column `email` on the `users` table. All the data in the column will be lost.';
    const files: Record<string, string> = {
      'databases/app/migrations/2_step/migration.sql': `/*\n  Warnings:\n\n  - ${loss}\n\n*/\n-- AlterTable\n`,
      'databases/app/migrations/3_step/migration.sql': `-- AlterTable\n  - ${loss}\n`,
      'docs/notes.sql': `/*\n  Warnings:\n\n  - ${loss}\n\n*/\n`,
    };
    const read = (path: string) => files[path] ?? null;
    expect(listDataLosses([...Object.keys(files), 'databases/app/migrations/4_gone/migration.sql'], read)).toEqual([
      { message: `databases/app/migrations/2_step/migration.sql: ${loss} Copy what you need above that statement before the migration runs.` },
    ]);
  });
});

describe('describeLocalProject', () => {
  const link = (status: number, body: unknown) => () => ({ call: async () => ({ status, body }), close: () => undefined });

  it('names the project as the local database knows it, or by its id', async () => {
    expect(await describeLocalProject('p-1', link(200, { name: 'Shop', slug: 'shop' }))).toBe('Shop (shop, local)');
    expect(await describeLocalProject('p-1', link(200, { name: 'shop', slug: 'shop' }))).toBe('shop (local)');
    expect(await describeLocalProject('p-1', link(404, { code: 'ERR_PROJECT_NOT_FOUND' }))).toBe('local project p-1');
    expect(await describeLocalProject('p-1', () => { throw new Error('not installed'); })).toBe('local project p-1');
  });
});
