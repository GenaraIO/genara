import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { formatOverview } from '../src/dispatch';

const ENTRY = path.resolve(import.meta.dir, '../src/main.ts');
const SKILL = '.claude/skills/genara/SKILL.md';
let home = '';

beforeAll(() => {
  home = realpathSync(mkdtempSync(path.join(tmpdir(), 'genara-guide-')));
});

afterAll(() => rmSync(home, { recursive: true, force: true }));

const makeFolder = (name: string, project = false): string => {
  const folder = path.join(home, name, 'src');
  mkdirSync(folder, { recursive: true });
  if (project) {
    mkdirSync(path.join(home, name, '.genara'));
    writeFileSync(path.join(home, name, '.genara', 'project.json'), JSON.stringify({ projectId: 'p-1', backend: 'cloud' }));
  }
  return folder;
};

async function runGenara(args: string[], cwd: string): Promise<{ code: number; out: string; err: string }> {
  const child = Bun.spawn(['bun', ENTRY, ...args], { cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', env: { ...process.env, GENARA_HOME: home } });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, out, err };
}

test('prints the skill as it is, in any folder', async () => {
  const result = await runGenara(['guide'], makeFolder('plain'));
  expect(result.code).toBe(0);
  expect(result.out).toBe(readFileSync(new URL('../../../skills/genara/SKILL.md', import.meta.url), 'utf8'));
});

test('--install writes into the root of the project, from a folder below it', async () => {
  const cwd = makeFolder('shop', true);
  const result = await runGenara(['guide', '--install', '--json'], cwd);
  expect(result.code).toBe(0);
  expect(JSON.parse(result.out)).toEqual({ folder: path.dirname(cwd), files: [{ file: SKILL, state: 'written' }, { file: '.agents/skills/genara/SKILL.md', state: 'written' }] });
  expect(existsSync(path.join(path.dirname(cwd), SKILL))).toBe(true);
  expect(existsSync(path.join(cwd, SKILL))).toBe(false);
});

test('--install outside a project is refused and writes nothing', async () => {
  const cwd = makeFolder('none');
  const result = await runGenara(['guide', '--install'], cwd);
  expect(result.code).not.toBe(0);
  expect(result.err).toContain('genara init');
  expect(existsSync(path.join(cwd, SKILL))).toBe(false);
});

test('help guide and guide --help show --install', async () => {
  const cwd = makeFolder('help');
  for (const result of await Promise.all([runGenara(['help', 'guide'], cwd), runGenara(['guide', '--help'], cwd)])) {
    expect(result.code).toBe(0);
    expect(result.out).toContain('--install');
  }
});

test('the overview lists guide once, also with local-workspace installed', () => {
  const guide = { word: 'guide', command: [], location: 'x', package: '@genara-io/local-workspace', help: 'old line' };
  for (const extensions of [new Map(), new Map([['guide', guide]])]) {
    // A line of the overview for the command guide: two spaces, the word, a space.
    expect(formatOverview(extensions).match(/^ {2}guide /gm)).toHaveLength(1);
  }
});
