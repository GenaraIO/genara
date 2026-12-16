import { describe, expect, it, spyOn, test } from 'bun:test';
import { assertCommandLine, buildErrorPayload, classifyError, CliError, getExitCode, isNetworkText, markCommandLine, parseRetryAfter } from '../../lib/cli/errors';
import { applyOutputMode, isColor, isJson, isQuiet, isYes, printOutput, reportError, resetOutputMode, writeLine } from '../../lib/cli/output';

test('maps each error code to its exit code', () => {
  expect(getExitCode('usage')).toBe(2);
  expect(getExitCode('no_terminal')).toBe(2);
  expect(getExitCode('not_logged_in')).toBe(3);
  expect(getExitCode('conflict')).toBe(4);
  expect(getExitCode('network')).toBe(5);
  expect(getExitCode('anything_else')).toBe(1);
});

test('keeps a CliError and turns connection failures into the network code', () => {
  const own = new CliError('conflict', 'x');

  expect(classifyError(own)).toBe(own);
  expect(classifyError(new TypeError('fetch failed'))).toMatchObject({ code: 'network', exit: 5 });
  expect(classifyError(new Error('boom', { cause: { code: 'ECONNREFUSED' } }))).toMatchObject({ code: 'network' });
  expect(classifyError(new Error('boom', { cause: { message: 'getaddrinfo ENOTFOUND host' } }))).toMatchObject({ code: 'network' });
  const bunError = Object.assign(new TypeError('Unable to connect.'), { code: 'ConnectionRefused', path: 'http://localhost:3998/p/sync' });
  expect(classifyError(bunError)).toMatchObject({ code: 'network', message: 'http://localhost:3998/p/sync is not reachable: Unable to connect.' });
  expect(classifyError('plain text')).toMatchObject({ code: 'error', exit: 1, message: 'plain text' });
  expect(isNetworkText('Registry https://x is not reachable: nope')).toBe(true);
  expect(isNetworkText('syntax error')).toBe(false);
});

test('builds the JSON error shape with a null hint when there is none', () => {
  expect(buildErrorPayload(new CliError('usage', 'm', 'h'))).toEqual({ error: { code: 'usage', message: 'm', hint: 'h' } });
  expect(buildErrorPayload(new CliError('usage', 'm'))).toEqual({ error: { code: 'usage', message: 'm', hint: null } });
});

test('web-app calls are refused until the command line marks itself', () => {
  const holder = globalThis as { genaraCli?: boolean };
  delete holder.genaraCli;

  expect(() => assertCommandLine()).toThrow('only from the command line');
  markCommandLine();
  expect(() => assertCommandLine()).not.toThrow();
});

test('reads the global flags', () => {
  expect(isJson({ json: true })).toBe(true);
  expect(isJson({ json: 'true' })).toBe(true);
  expect(isJson({})).toBe(false);
  expect(isQuiet({ quiet: true })).toBe(true);
  expect(isYes({ yes: true })).toBe(true);
});

test('colour needs a terminal and neither --no-color nor NO_COLOR', () => {
  expect(isColor({}, { isTTY: true }, {})).toBe(true);
  expect(isColor({ 'no-color': true }, { isTTY: true }, {})).toBe(false);
  expect(isColor({}, { isTTY: true }, { NO_COLOR: '1' })).toBe(false);
  expect(isColor({}, { isTTY: false }, {})).toBe(false);
});

test('prints text lines, JSON, or nothing under --quiet unless the lines are the data', () => {
  const write = spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    printOutput({}, { a: 1 }, ['one', 'two']);
    printOutput({ json: true }, { a: 1 }, ['one']);
    printOutput({ quiet: true }, {}, ['hidden']);
    printOutput({ quiet: true }, {}, ['shown'], { data: true });
    printOutput({}, {}, []);
    expect(write.mock.calls.map((call) => String(call[0]))).toEqual(['one\ntwo', '{\n  "a": 1\n}', 'shown']);
  } finally {
    write.mockRestore();
  }
});

test('reports an error as text with its hint, or as one JSON line, and returns the exit code', () => {
  const write = spyOn(process.stderr, 'write').mockImplementation(() => true);
  try {
    expect(reportError(new CliError('not_logged_in', 'nope', 'log in'), {})).toBe(3);
    expect(reportError(new CliError('usage', 'bad'), { json: true })).toBe(2);
    expect(reportError(new CliError('usage', 'bad'), {})).toBe(2);
    expect(write.mock.calls.map((call) => String(call[0]))).toEqual(['genara: nope\nhint: log in\n', '{"error":{"code":"usage","message":"bad","hint":null}}\n', 'genara: bad\n']);
  } finally {
    write.mockRestore();
  }
});

test('--json and --quiet silence console.log, plain mode leaves it alone, results still print', () => {
  const { log, info, warn } = console;
  const seen: string[] = [];
  console.log = (text: string) => void seen.push(text);
  const spy = console.log;
  try {
    applyOutputMode({});
    expect(console.log).toBe(spy);
    applyOutputMode({ quiet: true });
    expect(console.log).not.toBe(spy);
    expect(console.info).not.toBe(info);
    expect(console.warn).not.toBe(warn);
    console.log('progress');
    writeLine('result');
    expect(seen).toEqual(['result']);
  } finally {
    Object.assign(console, { log, info, warn });
    resetOutputMode();
  }
});

describe('parseRetryAfter', () => {
  it('reads seconds, an HTTP date, and nothing else', () => {
    const now = Date.parse('Tue, 15 Dec 2026 10:00:00 GMT');
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('30')).toBe(30_000);
    expect(parseRetryAfter(' 2 ')).toBe(2000);
    expect(parseRetryAfter('Tue, 15 Dec 2026 10:00:45 GMT', now)).toBe(45_000);
    expect(parseRetryAfter('Tue, 15 Dec 2026 09:00:00 GMT', now)).toBe(0);
    expect(parseRetryAfter('soon')).toBeUndefined();
  });
});

describe('CliError details', () => {
  it('carries the status and the asked wait when given', () => {
    const bare = new CliError('http_error', 'x');
    expect(bare.status).toBeUndefined();
    expect(bare.retryAfterMs).toBeUndefined();
    const full = new CliError('http_error', 'x', 'hint', { status: 429, retryAfterMs: 7000 });
    expect(full.status).toBe(429);
    expect(full.retryAfterMs).toBe(7000);
  });
});
