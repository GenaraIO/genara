import { expect, test } from 'bun:test';
import { assignPositionals, findClosest, matchCommand, measureDistance, parseInvocation, parseOptions, type CommandSpec } from '../../lib/cli/args';
import { COMMAND_SPECS, formatCommandHelp, formatHelp, formatOverview } from '../../lib/cli/help';

const names = ['serve', 'init', 'link', 'login', 'plugin pack', 'plugin trust', 'render'];
const parse = (...argv: string[]) => parseInvocation(argv, COMMAND_SPECS, names);
const fail = (...argv: string[]): unknown => {
  try {
    parse(...argv);
  } catch (error) {
    return error;
  }
  return undefined;
};

test('measures the distance between words', () => {
  expect(measureDistance('link', 'link')).toBe(0);
  expect(measureDistance('lnk', 'link')).toBe(1);
  expect(measureDistance('', 'run')).toBe(3);
});

test('suggests the nearest name, a prefix, and nothing for a stranger', () => {
  expect(findClosest('lnik', ['link', 'login'])).toBe('link');
  expect(findClosest('ren', ['render', 'run'])).toBe('render');
  expect(findClosest('banana', ['link', 'login'])).toBeUndefined();
});

test('matches two-word commands before one-word ones and keeps the rest', () => {
  expect(matchCommand(['plugin', 'pack', './dir'], names)).toEqual({ name: 'plugin pack', rest: ['./dir'] });
  expect(matchCommand(['link', 'shop', '--json'], names)).toEqual({ name: 'link', rest: ['shop', '--json'] });
  expect(matchCommand(['plugin'], names)).toBeNull();
});

test('shows help for no words, help, --help and help <command>', () => {
  expect(parse()).toEqual({ kind: 'help', topic: null });
  expect(parse('help')).toEqual({ kind: 'help', topic: null });
  expect(parse('--help')).toEqual({ kind: 'help', topic: null });
  expect(parse('--json')).toEqual({ kind: 'help', topic: null });
  expect(parse('help', 'plugin', 'pack')).toEqual({ kind: 'help', topic: 'plugin pack' });
  expect(parse('link', '--help')).toEqual({ kind: 'help', topic: 'link' });
  expect(parse('link', '-h')).toEqual({ kind: 'help', topic: 'link' });
});

test('reads positionals into their field names', () => {
  expect(parse('link', 'shop', 'svc-1', 'svc-2')).toEqual({ kind: 'command', command: 'link', flags: { projectId: 'shop', serviceIds: ['svc-1', 'svc-2'] } });
  expect(parse('plugin', 'trust', 'a.json', '--yes')).toEqual({ kind: 'command', command: 'plugin trust', flags: { archive: 'a.json', yes: true } });
});

test('moves global flags that come first behind the command', () => {
  expect(parse('--json', 'link', '--list')).toEqual({ kind: 'command', command: 'link', flags: { json: true, list: true } });
});

test('reads --name value, --name=value, lists and booleans', () => {
  const result = parse('render', '--project', 'shop', '--services=a,b', '--archive', 'x', '--archive', 'y', '--plan');

  expect(result).toEqual({ kind: 'command', command: 'render', flags: { project: 'shop', services: ['a', 'b'], archive: ['x', 'y'], plan: true } });
});

test('an optional value is taken only when one follows', () => {
  expect(parse('login', '--pat', 'genara_pat_x')).toMatchObject({ flags: { pat: 'genara_pat_x' } });
  expect(parse('login', '--pat', '--json')).toMatchObject({ flags: { pat: true, json: true } });
  expect(parse('login', '--pat')).toMatchObject({ flags: { pat: true } });
  expect(parse('login', '--pat=genara_pat_y')).toMatchObject({ flags: { pat: 'genara_pat_y' } });
});

test('a booleans takes true or false after = and nothing else', () => {
  expect(parse('render', '--plan=false')).toMatchObject({ flags: { plan: false } });
  expect(fail('render', '--plan=maybe')).toMatchObject({ code: 'usage', exit: 2 });
});

test('everything after -- is a positional', () => {
  expect(parse('link', '--', '--odd-name')).toMatchObject({ flags: { projectId: '--odd-name' } });
});

test('rejects an unknown option and names the nearest', () => {
  expect(fail('render', '--projct', 'x')).toMatchObject({ code: 'unknown_option', exit: 2, hint: expect.stringContaining('--project') });
  expect(fail('render', '--zzzzzzzz')).toMatchObject({ code: 'unknown_option' });
  expect(fail('render', '-x')).toMatchObject({ code: 'unknown_option' });
});

test('rejects a missing value, a missing argument and a surplus one', () => {
  expect(fail('render', '--project')).toMatchObject({ code: 'missing_value', exit: 2 });
  expect(fail('render', '--project', '--plan')).toMatchObject({ code: 'missing_value' });
  expect(fail('plugin', 'trust')).toMatchObject({ code: 'usage', exit: 2 });
  expect(fail('init', 'a', 'b')).toMatchObject({ code: 'usage', hint: expect.stringContaining('init') });
});

test('an unknown command names the nearest one; a group word lists its subcommands', () => {
  expect(fail('lnik')).toMatchObject({ code: 'unknown_command', exit: 2, hint: expect.stringContaining('link') });
  expect(fail('banana')).toMatchObject({ code: 'unknown_command' });
  expect(fail('plugin')).toMatchObject({ code: 'usage', message: 'plugin needs a subcommand: pack, trust' });
});

test('a command without a spec still parses its flags', () => {
  const result = parseInvocation(['status', '--json'], [], ['status']);

  expect(result).toEqual({ kind: 'command', command: 'status', flags: { json: true } });
});

test('serve is its own kind', () => {
  expect(parse('serve', '--port', '4000')).toEqual({ kind: 'serve', command: 'serve', flags: { port: '4000' } });
});

test('parseOptions and assignPositionals work on a bare spec', () => {
  const spec: CommandSpec = { name: 'x', summary: '', description: '', positionals: [{ name: 'a', field: 'a', required: true, description: '' }], options: [], examples: [] };
  const { flags, positionals } = parseOptions(['one', '--quiet'], spec);

  assignPositionals(positionals, spec, flags);

  expect(flags).toEqual({ quiet: true, a: 'one' });
});

test('help names purpose, options, examples and exit codes for every command', () => {
  for (const spec of COMMAND_SPECS) {
    const text = formatCommandHelp(spec);
    expect(text).toContain(spec.summary);
    expect(text).toContain('Examples:');
    expect(text).toContain('Exit codes:');
    for (const option of spec.options) expect(text).toContain(`--${option.name}`);
    for (const example of spec.examples) expect(text).toContain(example);
  }
});

test('the overview lists commands, global options and the exit code table', () => {
  const text = formatOverview(names);

  for (const name of names) expect(text).toContain(name);
  expect(text).toContain('--json');
  expect(text).toContain('  4  conflict');
  expect(formatHelp('nothing', names)).toBeUndefined();
  expect(formatHelp('link', names)).toContain('genara link');
});

test('a passthrough command keeps unknown options as given and answers --help itself', () => {
  const spec: CommandSpec = { name: 'tool', summary: '', description: '', positionals: [{ name: 'name', field: 'tool', description: '' }], options: [], examples: [], passthrough: true };
  expect(parseOptions(['create_service', '--project-id', 'p', '--dry-run', '--n=3', '--json'], spec)).toEqual({ flags: { 'project-id': 'p', 'dry-run': true, n: '3', json: true }, positionals: ['create_service'] });
  const parsed = parseInvocation(['tool', 'create_service', '--help'], [spec], ['tool']);
  expect(parsed).toEqual({ kind: 'command', command: 'tool', flags: { help: true, tool: 'create_service' } });
});
