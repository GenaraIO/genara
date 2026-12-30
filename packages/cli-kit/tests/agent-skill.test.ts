import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { formatSkillFiles, installAgentSkill, offerAgentSkill, PROJECT_SKILL, SKILL_FILES } from '../src/agent-skill';

let root = '';
let lines: string[] = [];
let log: ReturnType<typeof spyOn>;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'genara-skill-'));
  lines = [];
  log = spyOn(console, 'log').mockImplementation((line: string) => void lines.push(line));
});

afterEach(() => {
  log.mockRestore();
  rmSync(root, { recursive: true, force: true });
});

const installed = (): boolean[] => SKILL_FILES.map((file) => existsSync(path.join(root, file)));

test('writes the skill for Claude Code and for the other agents, and a second time changes nothing', () => {
  expect(installAgentSkill(root).map(({ state }) => state)).toEqual(['written', 'written']);
  for (const file of SKILL_FILES) expect(readFileSync(path.join(root, file), 'utf8')).toBe(PROJECT_SKILL);
  expect(installAgentSkill(root).map(({ state }) => state)).toEqual(['unchanged', 'unchanged']);
});

test('keeps a file someone wrote and says so', () => {
  const own = path.join(root, SKILL_FILES[0]!);
  mkdirSync(path.dirname(own), { recursive: true });
  writeFileSync(own, 'mine');

  const files = installAgentSkill(root);

  expect(files.map(({ state }) => state)).toEqual(['kept', 'written']);
  expect(readFileSync(own, 'utf8')).toBe('mine');
  expect(formatSkillFiles(files)[0]).toContain('kept');
});

test('is a skill with name and description that sends the agent to the guide', () => {
  expect(PROJECT_SKILL.startsWith('---\nname: genara\ndescription: ')).toBe(true);
  expect(PROJECT_SKILL).toContain('Run `genara guide`');
});

test('the offer installs on yes, writes nothing on no', async () => {
  await offerAgentSkill(root, {}, async () => false);
  expect(installed()).toEqual([false, false]);
  expect(lines).toEqual([]);
  await offerAgentSkill(root, {}, async () => true);
  expect(installed()).toEqual([true, true]);
});

test('the offer installs with --yes without a question', async () => {
  await offerAgentSkill(root, { yes: true }, async () => {
    throw new Error('asked');
  });
  expect(installed()).toEqual([true, true]);
});

test('without anyone to ask the offer names the command, and is silent once the skill is there', async () => {
  await offerAgentSkill(root, {});
  expect(installed()).toEqual([false, false]);
  expect(lines.join('\n')).toContain('genara guide --install');
  installAgentSkill(root);
  lines = [];
  await offerAgentSkill(root, {});
  expect(lines).toEqual([]);
});
