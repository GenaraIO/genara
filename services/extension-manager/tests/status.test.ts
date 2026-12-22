import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { completeWords, completionScript, readHelpWords } from '../src/completion';
import { formatDoctor, formatStatus, readStatus } from '../src/status';
import type { FoundExtension } from '../../../packages/cli-kit/src/discovery';

const dir = mkdtempSync(path.join(tmpdir(), 'genara-status-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('genara status', () => {
  it('names the login and the project of the folder, from the files alone', () => {
    const root = path.join(dir, 'shop');
    mkdirSync(path.join(root, '.genara', 'sub'), { recursive: true });
    writeFileSync(path.join(root, '.genara', 'project.json'), JSON.stringify({ projectId: 'p1', backend: 'local', cloud: { projectId: 'c1' } }));
    const status = readStatus(path.join(root, '.genara', 'sub'), { apiBase: 'https://app.genara.io', pat: 'x' });
    expect(status).toEqual({ login: { email: null, apiBase: 'https://app.genara.io', method: 'token' }, project: { folder: root, projectId: 'p1', backend: 'local', platformProjectId: 'c1' } });
    expect(formatStatus(status)).toEqual(['signed in at https://app.genara.io (with a token)', `project p1 in ${root}`, 'the model lives local, in the database of genara studio; genara run pulls the platform project c1']);
    expect(formatStatus(readStatus(dir, null))).toEqual(['not signed in (genara login)', 'this folder belongs to no project (genara init, or genara link for one of the platform)']);
  });

  it('doctor says what to fix', () => {
    const lines = formatDoctor([{ check: 'node', ok: true, detail: '24.1.0' }, { check: 'bun', ok: false, detail: 'not found', hint: 'install it' }]);
    expect(lines).toEqual(['ok  node  24.1.0', 'no  bun   not found', '          install it', '1 to fix.']);
  });
});

const HELP = `Usage: genara model data-types [options] [command]

the data types

Options:
  --project <value>  the project
  -h, --help         display help for command

Commands:
  list [options]     the data types
  create [options]   create a data type
  help [command]     display help for command
`;

describe('genara completion', () => {
  it('reads the commands and options of a help text', () => {
    expect(readHelpWords(HELP)).toEqual({ commands: ['list', 'create'], options: ['--project', '-h', '--help'] });
  });

  it('offers the first words, then what the help of the extension lists', () => {
    const model: FoundExtension = { word: 'model', command: ['genara-model'], location: '/bin/genara-model' };
    const extensions = new Map([['model', model]]);
    const asked: string[][] = [];
    const help = (command: string[]): string => (asked.push(command), HELP);
    expect(completeWords([], 'st', extensions, ['studio', 'status', 'model'], help)).toEqual(['status', 'studio']);
    expect(completeWords(['model', 'data-types'], 'c', extensions, [], help)).toEqual(['create']);
    expect(asked[0]).toEqual(['genara-model', 'data-types', '--help']);
    expect(completeWords(['model', 'data-types'], '--p', extensions, [], help)).toEqual(['--project']);
    expect(completeWords(['nothing'], '', extensions, [], help)).toEqual([]);
  });

  it('has a script for zsh and bash, none for other shells', () => {
    expect(completionScript('zsh')).toContain('compdef _genara genara');
    expect(completionScript('bash')).toContain('complete -o default -F _genara genara');
    expect(completionScript('fish')).toBeNull();
  });
});
