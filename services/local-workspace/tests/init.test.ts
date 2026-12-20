import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { planInit, suggestFolder, type InitQuestions } from '../src/extension';

const answers = (text: string[], yes = true): InitQuestions & { asked: string[] } => {
  const asked: string[] = [];
  return {
    asked,
    text: async (question, fallback) => (asked.push(`${question} (${fallback})`), text.shift() || fallback),
    yes: async (question) => (asked.push(question), yes),
  };
};

const quiet = async <T>(work: () => Promise<T>): Promise<T> => {
  const log = console.log;
  console.log = () => undefined;
  try {
    return await work();
  } finally {
    console.log = log;
  }
};

describe('genara init asks', () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'shop-'));

  it('for the name and the folder, each with a default, then whether to go on', async () => {
    const questions = answers(['', '']);
    expect(await quiet(() => planInit({}, cwd, questions))).toEqual({ name: path.basename(cwd), folder: '.' });
    expect(questions.asked).toEqual([`Project name (${path.basename(cwd)})`, 'Folder (.)', 'Create it? [Y/n] ']);
  });

  it('only for what the command line left out, and creates nothing on no', async () => {
    const questions = answers([], false);
    expect(await quiet(() => planInit({ name: 'Shop' }, cwd, questions))).toBeNull();
    expect(questions.asked).toEqual(['Folder (.)', 'Create it? [Y/n] ']);
  });

  it('suggests a new folder where the folder belongs to a project already', () => {
    const linked = mkdtempSync(path.join(tmpdir(), 'linked-'));
    mkdirSync(path.join(linked, '.genara'));
    writeFileSync(path.join(linked, '.genara', 'project.json'), '{"projectId":"p1"}');
    expect(suggestFolder(linked, 'My Shop')).toBe('./my-shop');
    expect(suggestFolder(cwd, 'My Shop')).toBe('.');
  });

  it('nothing without a terminal: the folder where the user stands, named after it', async () => {
    expect(await planInit({}, cwd, undefined)).toEqual({ name: path.basename(cwd), folder: '.' });
    expect(await planInit({ folder: 'sub' }, cwd, undefined)).toEqual({ name: 'sub', folder: 'sub' });
    expect(await planInit({ 'from-spec': 'spec.json' }, cwd, undefined)).toEqual({ name: undefined, folder: '.' });
  });
});
