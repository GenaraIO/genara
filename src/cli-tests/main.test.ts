import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ENTRY = path.resolve(import.meta.dir, '../cli/main.ts');
const projects = [{ id: 'id-1', name: 'Shop', slug: 'shop' }];
const fake = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: (request) =>
    request.headers.get('authorization') === 'Bearer genara_pat_test' ? Response.json({ data: projects, total: 1, page: 1, limit: 100 }) : new Response('no', { status: 401 }),
});

let home = '';
let work = '';
let bare = '';

beforeAll(() => {
  home = mkdtempSync(path.join(tmpdir(), 'genara-main-'));
  work = path.join(home, 'work');
  mkdirSync(work, { recursive: true });
  // Bun reads the decorator settings from the working directory, so the temporary one points at the project's.
  writeFileSync(path.join(work, 'tsconfig.json'), JSON.stringify({ extends: path.resolve(import.meta.dir, '../../tsconfig.json') }));
  // A user's project folder: no tsconfig, no node_modules, no database.
  bare = path.join(home, 'bare');
  mkdirSync(bare, { recursive: true });
});

afterAll(() => {
  fake.stop(true);
  rmSync(home, { recursive: true, force: true });
});

// Runs the real entry point with no terminal on any stream, like an agent or a script would.
async function run(args: string[], env: Record<string, string> = {}, cwd = work): Promise<{ code: number; out: string; err: string }> {
  const child = Bun.spawn(['bun', ENTRY, ...args], {
    cwd,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, GENARA_HOME: home, GENARA_DATA_DIR: path.join(home, 'data'), GENARA_PROJECTS_DIR: path.join(home, 'projects'), GENARA_CREDENTIALS_FILE: path.join(home, 'credentials.json'), GENARA_PAT: '', ...env },
  });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, out, err };
}

const signedIn = { GENARA_PAT: 'genara_pat_test', GENARA_API_BASE: `http://127.0.0.1:${fake.port}` };

describe('the command line as a process', () => {
  it('prints the overview with exit codes and needs no database', async () => {
    const result = await run(['help']);

    expect(result.code).toBe(0);
    expect(result.out).toContain('Commands:');
    expect(result.out).toContain('Exit codes:');
  });

  it('runs help and the platform commands from a folder without tsconfig, node_modules or database', async () => {
    const help = await run(['help'], {}, bare);
    const list = await run(['link', '--list', '--json'], signedIn, bare);

    expect(help.code).toBe(0);
    expect(help.out).toContain('Commands:');
    expect(list.code).toBe(0);
    expect(JSON.parse(list.out)).toEqual({ linked: false, projects });
    expect(existsSync(path.join(bare, 'data'))).toBe(false);
  }, 30_000);

  it('prints help for one command with --help and as help <command>', async () => {
    for (const args of [['link', '--help'], ['help', 'link']]) {
      const result = await run(args);
      expect(result.code).toBe(0);
      expect(result.out).toContain('Examples:');
      expect(result.out).toContain('--list');
    }
  });

  it('answers an unknown command with exit 2 and the nearest name', async () => {
    const result = await run(['lnik']);

    expect(result.code).toBe(2);
    expect(result.err).toContain('Did you mean `link`');
  });

  it('answers an unknown option with exit 2, as JSON under --json', async () => {
    const result = await run(['render', '--projct', 'x', '--json']);

    expect(result.code).toBe(2);
    expect(JSON.parse(result.err)).toMatchObject({ error: { code: 'unknown_option', hint: expect.stringContaining('--project') } });
    expect(result.out).toBe('');
  });

  it('answers link without a terminal with exit 2 instead of waiting', async () => {
    const result = await run(['link'], signedIn);

    expect(result.code).toBe(2);
    expect(result.err).toContain('needs a terminal');
  }, 30_000);

  it('lists the platform projects as JSON on stdout only', async () => {
    const result = await run(['link', '--list', '--json'], signedIn);

    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toEqual({ linked: false, projects });
    expect(result.err).toBe('');
  }, 30_000);

  it('answers exit 3 when nobody is signed in', async () => {
    const result = await run(['link', '--list', '--json']);

    expect(result.code).toBe(3);
    expect(JSON.parse(result.err).error.code).toBe('not_logged_in');
  }, 30_000);

  it('answers exit 5 when the platform cannot be reached', async () => {
    const result = await run(['link', '--list'], { GENARA_PAT: 'genara_pat_test', GENARA_API_BASE: 'http://127.0.0.1:1' });

    expect(result.code).toBe(5);
  }, 30_000);

  it('binds a slug and then reports the directory as linked', async () => {
    const linked = await run(['link', 'shop', '--json'], signedIn);

    expect(linked.code).toBe(0);
    expect(JSON.parse(linked.out)).toMatchObject({ linked: true, projectId: 'id-1', slug: 'shop' });
  }, 30_000);

  it('creates a local project and reports it as JSON', async () => {
    // The development entry finds its migrations in the working directory, so this one runs from the project.
    const result = await run(['init', 'demo', '--folder', path.join(home, 'demo'), '--json'], {}, path.resolve(import.meta.dir, '../..'));

    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ name: 'demo', slug: 'demo' });
  }, 30_000);
});
