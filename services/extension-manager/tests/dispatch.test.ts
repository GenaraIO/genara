import { afterAll, beforeAll, describe, expect, it, spyOn } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FoundExtension } from '../../../packages/cli-kit/src/discovery';
import { CATALOG } from '../src/catalog';
import { CORE_VERSION, formatOverview, formatVersions, main, readVersions } from '../src/dispatch';
import { readCliVersions } from '../../../scripts/cli-version';

const ENTRY = path.resolve(import.meta.dir, '../src/main.ts');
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
  writeFileSync(path.join(work, 'tsconfig.json'), JSON.stringify({ extends: path.resolve(import.meta.dir, '../../../tsconfig.json') }));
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
    expect(result.out).toMatch(/^ {2}login +sign in to the Genara platform$/m);
    expect(result.out).toContain('Exit codes: 0 success');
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
    expect(result.err).toContain('Did you mean `genara link`');
  });

  it('answers an unknown option with exit 2, as JSON under --json', async () => {
    const result = await run(['plugin', 'dev', '--spc', 'x', '--json']);

    expect(result.code).toBe(2);
    expect(JSON.parse(result.err)).toMatchObject({ error: { code: 'unknown_option', hint: expect.stringContaining('--spec') } });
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

  it('init and link add the skill for agents with --yes, and otherwise only name the command', async () => {
    const skill = path.join('.claude', 'skills', 'genara', 'SKILL.md');
    const cases = [
      { args: ['init', 'skill-yes', '--folder', '.', '--yes'], added: true },
      { args: ['init', 'skill-hint', '--folder', '.'], added: false },
      { args: ['link', 'shop', '--yes'], added: true },
      { args: ['link', 'shop'], added: false },
    ];
    for (const [index, { args, added }] of cases.entries()) {
      const folder = path.join(home, `skill-${index}`);
      mkdirSync(folder);
      const result = await run(args, signedIn, folder);
      expect(result.code).toBe(0);
      expect(existsSync(path.join(folder, skill))).toBe(added);
      expect(result.out.includes('genara guide --install')).toBe(!added);
    }
  }, 30_000);

  it('creates a local project and reports it as JSON', async () => {
    // local-workspace of a checkout finds its migrations beside its source, wherever the user stands.
    const result = await run(['init', 'demo', '--folder', path.join(home, 'demo'), '--json'], {}, bare);

    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({ name: 'demo', slug: 'demo' });
  }, 30_000);

  it('lists the extensions of the checkout as JSON', async () => {
    const result = await run(['extension', 'list', '--json']);

    expect(result.code).toBe(0);
    const rows = JSON.parse(result.out) as { word: string; package: string }[];
    expect(rows).toContainEqual(expect.objectContaining({ word: 'login', package: '@genara-io/render-sync' }));
    expect(rows).toContainEqual(expect.objectContaining({ word: 'model', package: '@genara-io/model-editor' }));
  });

  it('passes the exit code of the extension through and runs nested words', async () => {
    const result = await run(['plugin', 'list', '--bogus', '--json']);

    expect(result.code).toBe(2);
    expect(JSON.parse(result.err).error.code).toBe('unknown_option');
  }, 30_000);
});

describe('dispatch without the extensions installed', () => {
  it('names the package that brings a word, and the closest word for a typo', async () => {
    const errors: string[] = [];
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((chunk: string) => (errors.push(String(chunk)), true)) as typeof process.stderr.write;
    try {
      expect(await main(['login'], new Map())).toBe(2);
      expect(await main(['stdio'], new Map())).toBe(2);
    } finally {
      process.stderr.write = write;
    }
    const text = errors.join('');
    expect(text).toContain('genara extension install render-sync');
    expect(text).toContain('genara studio');
  });

  it('names the official extensions that are missing at the end of the overview', () => {
    const text = formatOverview(new Map());
    const last = text.split('\n').at(-1)!;
    for (const entry of CATALOG) expect(last).toContain(entry.name);
    expect(last).toContain('genara extension install <name>');
  });

  it('lists a command per line, in the order of the catalog, and the many words of a model editor as one block', () => {
    const found = (word: string, pkg: string, help = '', summary = ''): [string, { word: string; command: string[]; location: string; package: string; help: string; summary: string }] => [word, { word, command: [], location: pkg, package: pkg, help, summary }];
    const nouns = Array.from({ length: 10 }, (_, index) => found(`noun${index}`, '@genara-io/model-editor-local', 'list, get', 'edit local projects: services and the rest'));
    const text = formatOverview(new Map([found('studio', '@genara-io/local-workspace', 'open the web app'), found('login', '@genara-io/render-sync', 'sign in'), found('cloud', '@genara-io/model-editor-cloud', '', 'edit platform projects'), ...nouns]));
    const lines = text.split('\n');
    expect(lines.slice(2, 6)).toEqual(['Commands:', '  login       sign in', '  studio      open the web app', '  cloud       edit platform projects']);
    expect(text).toContain('Edit local projects (genara <noun> <verb>):\n  noun0, noun1,');
    expect(text).not.toContain('  noun0  ');
  });
});

describe('genara extension install|uninstall|upgrade', () => {
  const quiet = async (run: () => Promise<number>): Promise<number> => {
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = (() => true) as typeof process.stderr.write;
    try {
      return await run();
    } finally {
      process.stderr.write = write;
    }
  };

  it('installs by short name with the package manager, and reports its failure', async () => {
    const commands: string[][] = [];
    const run = async (command: string[]) => (commands.push(command), 0);
    process.env.GENARA_PACKAGE_MANAGER = 'npm';
    try {
      expect(await main(['extension', 'install', 'local-workspace', 'render-sync@0.2.0'], new Map(), { run })).toBe(0);
      expect(await main(['extension', 'uninstall', 'local-workspace'], new Map(), { run })).toBe(0);
      expect(commands).toEqual([
        ['npm', 'install', '-g', '@genara-io/local-workspace', '@genara-io/render-sync@0.2.0'],
        ['npm', 'uninstall', '-g', '@genara-io/local-workspace'],
      ]);
      expect(await quiet(() => main(['extension', 'install', 'local-workspace'], new Map(), { run: async () => 1 }))).toBe(1);
      expect(await quiet(() => main(['extension', 'install', 'nothing'], new Map(), { run }))).toBe(2);
    } finally {
      delete process.env.GENARA_PACKAGE_MANAGER;
    }
  });

  it('upgrades every official extension that is installed', async () => {
    const commands: string[][] = [];
    const installed = new Map([['login', { word: 'login', command: ['x'], location: 'x', package: '@genara-io/render-sync' }], ['mine', { word: 'mine', command: ['y'], location: 'y', package: 'someone-else' }]]);
    process.env.GENARA_PACKAGE_MANAGER = 'bun';
    try {
      expect(await main(['extension', 'upgrade'], installed, { run: async (command) => (commands.push(command), 0) })).toBe(0);
    } finally {
      delete process.env.GENARA_PACKAGE_MANAGER;
    }
    expect(commands).toEqual([['bun', 'add', '-g', '@genara-io/render-sync@latest']]);
  });

  it('offers a missing extension in a terminal and installs nothing on no', async () => {
    const commands: string[][] = [];
    const questions: string[] = [];
    const code = await quiet(() => main(['init', 'x'], new Map(), { run: async (command) => (commands.push(command), 0), ask: async (question) => (questions.push(question), false) }));
    expect(code).toBe(2);
    expect(questions[0]).toContain('@genara-io/local-workspace');
    expect(commands).toEqual([]);
  });
});

describe('genara version', () => {
  it('is one version for the core and every command line service', () => {
    const versions = readCliVersions(path.resolve(import.meta.dir, '../../..'));
    expect(versions.length).toBeGreaterThanOrEqual(5);
    expect(new Set(versions.map((entry) => entry.version))).toEqual(new Set([CORE_VERSION]));
  });

  it('lists each installed extension with its version and marks an official one of another version', () => {
    const at = (word: string, pkg: string, version?: string): [string, FoundExtension] => [word, { word, command: [], location: pkg, package: pkg, version }];
    const report = readVersions(new Map([at('login', '@genara-io/render-sync', '0.2.0'), at('link', '@genara-io/render-sync', '0.2.0'), at('studio', '@genara-io/local-workspace', '0.1.0'), at('mine', 'someone-else', '3.0.0')]), '0.2.0');
    expect(report.extensions).toEqual([
      { name: 'render-sync', package: '@genara-io/render-sync', version: '0.2.0', matches: true },
      { name: 'local-workspace', package: '@genara-io/local-workspace', version: '0.1.0', matches: false },
      { name: 'someone-else', package: 'someone-else', version: '3.0.0', matches: true },
    ]);
    const text = formatVersions(report);
    expect(text.split('\n')[0]).toBe('genara 0.2.0');
    expect(text).toContain('local-workspace  0.1.0  (differs)');
    expect(text).toContain('genara extension upgrade');
  });

  it('names the upgrade after a failed command when an extension is of another version', async () => {
    const at = (exit: number, version: string): Map<string, FoundExtension> => new Map([['pull', { word: 'pull', command: [process.execPath, '-e', `process.exit(${exit})`, '--'], location: 'x', package: '@genara-io/render-sync', version }]]);
    const readHints = async (args: string[], extensions: Map<string, FoundExtension>): Promise<string[]> => {
      const lines: string[] = [];
      const print = spyOn(console, 'error').mockImplementation((line: string) => void lines.push(line));
      try {
        await main(args, extensions);
      } finally {
        print.mockRestore();
      }
      return lines;
    };
    expect(await readHints(['pull'], at(1, '0.1.0'))).toEqual([`hint: genara is ${CORE_VERSION}, but render-sync is 0.1.0. Run \`genara extension upgrade\`, then try again.`]);
    expect(await readHints(['pull'], at(1, CORE_VERSION))).toEqual([]);
    expect(await readHints(['pull'], at(0, '0.1.0'))).toEqual([]);
    expect(await readHints(['pull'], at(6, '0.1.0'))).toEqual([]);
    expect(await readHints(['pull', '--json'], at(1, '0.1.0'))).toEqual([]);
  });

  it('answers --version, -v and version as a process', async () => {
    for (const word of ['--version', '-v', 'version']) {
      const result = await run([word]);
      expect(result.code).toBe(0);
      expect(result.out.split('\n')[0]).toBe(`genara ${CORE_VERSION}`);
    }
    expect(JSON.parse((await run(['version', '--json'])).out).version).toBe(CORE_VERSION);
  }, 30_000);
});
