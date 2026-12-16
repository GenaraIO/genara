import { PassThrough } from 'node:stream';
import { expect, test } from 'bun:test';
import { assertTerminal, filterItems, formatMenu, hasTerminal, promptSelect, type PromptItem } from '../../lib/cli/prompt';

const items: PromptItem<string>[] = [
  { label: 'alpha', hint: 'First', value: 'a' },
  { label: 'beta', hint: 'Second', value: 'b' },
  { label: 'gamma', hint: 'Third', value: 'c' },
];

// Terminal keys as bytes, the way a raw-mode stdin delivers them.
const KEYS = { up: '\x1b[A', down: '\x1b[B', enter: '\r', escape: '\x1b', backspace: '\x7f', ctrlC: '\x03' };

const makeStreams = () => {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => undefined });
  const output = Object.assign(new PassThrough(), { isTTY: true });
  let text = '';
  output.on('data', (chunk: Buffer) => {
    text += chunk.toString();
  });
  return { input, output, read: () => text };
};

// Starts the picker, then feeds one key at a time with a pause so the key parser sees each one alone.
async function pick(keys: string[], options: { color?: boolean } = {}) {
  const streams = makeStreams();
  const running = promptSelect({ message: 'Pick:', items, input: streams.input, output: streams.output, pageSize: 2, ...options });
  for (const key of keys) {
    await Bun.sleep(8);
    streams.input.write(key);
  }
  return { value: await running, text: streams.read() };
}

test('filters by every word, in label or hint, ignoring case', () => {
  expect(filterItems(items, 'AL').map((item) => item.value)).toEqual(['a']);
  expect(filterItems(items, 'second b').map((item) => item.value)).toEqual(['b']);
  expect(filterItems(items, '  ').length).toBe(3);
  expect(filterItems(items, 'zzz')).toEqual([]);
});

test('formats the menu with a marker on the cursor row and a window of rows', () => {
  const lines = formatMenu({ message: 'Pick:', items, query: '', cursor: 2, pageSize: 2, color: false });

  expect(lines[0]).toBe('Pick:');
  expect(lines[1]).toBe('filter: ');
  expect(lines.slice(2, 4)).toEqual(['  beta  Second', '> gamma  Third']);
  expect(lines.at(-1)).toContain('3/3');
});

test('marks the cursor row with inverse video only when colour is on', () => {
  const state = { message: 'Pick:', items, query: '', cursor: 0, pageSize: 5, color: true };

  expect(formatMenu(state)[2]).toContain('\x1b[7m');
  expect(formatMenu({ ...state, color: false })[2]).not.toContain('\x1b[');
  expect(formatMenu({ ...state, query: 'zzz' })[2]).toBe('  (no match)');
});

test('enter takes the first row', async () => {
  expect((await pick([KEYS.enter])).value).toBe('a');
});

test('arrow keys move the cursor and stop at both ends', async () => {
  expect((await pick([KEYS.down, KEYS.down, KEYS.down, KEYS.enter])).value).toBe('c');
  expect((await pick([KEYS.down, KEYS.up, KEYS.up, KEYS.enter])).value).toBe('a');
});

test('typing filters the list and backspace widens it again', async () => {
  expect((await pick(['g', KEYS.enter])).value).toBe('c');
  expect((await pick(['g', 'x', KEYS.backspace, KEYS.enter])).value).toBe('c');
  expect((await pick(['g', KEYS.backspace, KEYS.down, KEYS.enter])).value).toBe('b');
});

test('enter on an empty filter result does nothing until the filter matches again', async () => {
  expect((await pick(['z', KEYS.enter, KEYS.backspace, KEYS.enter])).value).toBe('a');
});

test('q on an empty filter, escape and ctrl-c cancel', async () => {
  expect((await pick(['q'])).value).toBeNull();
  expect((await pick([KEYS.escape])).value).toBeNull();
  expect((await pick([KEYS.ctrlC])).value).toBeNull();
});

test('q inside a filter is a letter, not a quit', async () => {
  const items2: PromptItem<string>[] = [{ label: 'equal', value: 'equal' }, { label: 'other', value: 'o' }];
  const streams = makeStreams();
  const running = promptSelect({ message: 'Pick:', items: items2, input: streams.input, output: streams.output });
  for (const key of ['e', 'q', KEYS.enter]) {
    await Bun.sleep(8);
    streams.input.write(key);
  }

  expect(await running).toBe('equal');
});

test('ignores keys that carry nothing, and ends when input ends', async () => {
  const streams = makeStreams();
  const running = promptSelect({ message: 'Pick:', items, input: streams.input, output: streams.output });
  await Bun.sleep(8);
  streams.input.write('\x01');
  streams.input.end();

  expect(await running).toBeNull();
});

test('clears the menu and leaves one line naming the choice', async () => {
  const { text } = await pick([KEYS.down, KEYS.enter]);

  expect(text.trimEnd().endsWith('Pick: beta')).toBe(true);
  expect(text).toContain('\x1b[0J');
});

test('knows whether both ends are a terminal and refuses to ask otherwise', () => {
  const on = makeStreams();
  const off = Object.assign(new PassThrough(), { isTTY: false });

  expect(hasTerminal(on.input, on.output)).toBe(true);
  expect(hasTerminal(off, on.output)).toBe(false);
  expect(() => assertTerminal('pass a name', off, on.output)).toThrow('needs a terminal');
  expect(() => assertTerminal('pass a name', on.input, on.output)).not.toThrow();
});
