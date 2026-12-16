import { describe, expect, it } from 'bun:test';
import {
  capLogs,
  bundleObject,
  MAX_LOG_CHARS_PER_JOB,
  MAX_LOG_CHARS_PER_PLUGIN,
  MAX_LOG_LINE_CHARS,
  parseJobResult,
  resultSubject,
  isSafeRelativePath,
  JOB_SUBJECT,
  MAX_OUTPUT_FILES,
  treeObject,
  parseJobOutput,
  parseJobRequest,
  type JobResult,
} from '../src/runtime/index';

const KEY = 'a'.repeat(64);
const OUTPUT = {
  ordered: ['genara/a'],
  serviceIds: ['svc-api'],
  files: { 'services/api/src/main.ts': 'x', '.genara/spec.json': '{}' },
  writers: { 'services/api/src/main.ts': 'genara/a' },
  errors: [],
};
const ACCESS = {
  endpoint: 'http://rgw.example:8080',
  region: 'us-east-1',
  bucket: 'genara-renders',
  accessKeyId: 'AK',
  secretAccessKey: 'SK',
  sessionToken: 'ST',
  expiresAt: '2026-11-15T12:00:00Z',
};
const parse = (value: unknown) => parseJobOutput(JSON.stringify(value));

describe('runner protocol', () => {
  it('names the subject and the two objects of a job', () => {
    expect(JOB_SUBJECT).toBe('plugin.job.render');
    expect(bundleObject('render', KEY)).toBe(`bundles/render/${KEY}.json`);
    expect(treeObject('transition', KEY)).toBe(`trees/transition/${KEY}.json`);
    expect(resultSubject(KEY)).toBe(`plugin.result.${KEY}`);
  });
});

describe('capLogs', () => {
  it('keeps short logs as they are', () => {
    expect(capLogs({ 'genara/a': ['info: hi'], 'genara/b': [] })).toEqual({ 'genara/a': ['info: hi'], 'genara/b': [] });
  });

  it('cuts a long line', () => {
    const [line] = capLogs({ p: ['x'.repeat(MAX_LOG_LINE_CHARS + 50)] }).p!;
    expect(line).toHaveLength(MAX_LOG_LINE_CHARS + 1);
    expect(line!.endsWith('…')).toBe(true);
  });

  it('stops a plugin at its budget and says how much it dropped', () => {
    const fit = MAX_LOG_CHARS_PER_PLUGIN / 1024;
    const kept = capLogs({ p: Array.from({ length: 100 }, () => 'y'.repeat(1024)) }).p!;
    expect(kept).toHaveLength(fit + 1);
    expect(kept.at(-1)).toBe(`… ${100 - fit} more lines dropped`);
  });

  it('counts empty lines, so their number stays bounded', () => {
    expect(capLogs({ p: Array.from({ length: MAX_LOG_CHARS_PER_PLUGIN + 5 }, () => '') }).p!.at(-1)).toBe('… 5 more lines dropped');
  });

  it('stops the whole job at its budget', () => {
    const full = Array.from({ length: 32 }, () => 'z'.repeat(1_000));
    const logs = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`p${i}`, full]));
    const total = Object.values(capLogs(logs)).flat().filter((line) => !line.startsWith('…')).join('').length;
    expect(total).toBeLessThanOrEqual(MAX_LOG_CHARS_PER_JOB);
  });
});

describe('isSafeRelativePath', () => {
  it.each(['a.ts', 'services/api/src/main.ts', '.genara/snapshot.json', '..hidden/x'])('accepts %p', (path) => {
    expect(isSafeRelativePath(path)).toBe(true);
  });

  it.each(['', '/etc/passwd', 'C:/x', 'c:x', 'a/../../b', '..', 'a/./b', 'a//b', 'a/', 'a\\b', 'a\0b', 'x'.repeat(1025)])('refuses %p', (path) => {
    expect(isSafeRelativePath(path)).toBe(false);
  });
});

describe('parseJobOutput', () => {
  it('accepts a well-formed output, failed states included', () => {
    expect(parse(OUTPUT)).toEqual({ ok: true, value: OUTPUT });
    for (const failed of ['timeout', 'credentials expired', 'bundle missing', 'store refused', 'crashed (exit 1)', 'crashed (signal SIGKILL)', 'invalid output (files: custom)']) {
      expect(parse({ ...OUTPUT, failed }).ok).toBe(true);
    }
  });

  // The reason ends up in a log: it names the field and the code, never the offending value.
  it.each([
    ['not JSON', 'sk_live_secret {', 'not JSON'],
    ['not an object', 7, 'root: invalid_type'],
    ['a path outside the project', { ...OUTPUT, files: { '../sk_live_secret': 'x' } }, 'files: invalid_key'],
    ['an absolute writer path', { ...OUTPUT, writers: { '/etc/sk_live_secret': 'p' } }, 'writers: invalid_key'],
    ['a wrong type', { ...OUTPUT, errors: [{ secret: 'sk_live_secret' }] }, 'errors: invalid_type'],
    ['an unknown failure', { ...OUTPUT, failed: 'sk_live_secret' }, 'failed: invalid_union'],
    ['an oversized file', { ...OUTPUT, files: { 'a.ts': 'x'.repeat(10 * 1024 * 1024 + 1) } }, 'files: too_big'],
  ])('refuses %s', (_name, value, reason) => {
    const result = typeof value === 'string' ? parseJobOutput(value) : parse(value);
    expect(result).toEqual({ ok: false, reason });
    expect(JSON.stringify(result)).not.toContain('sk_live_secret');
  });

  it('refuses more files than an export may carry', () => {
    const files = Object.fromEntries(Array.from({ length: MAX_OUTPUT_FILES + 1 }, (_, i) => [`f${i}`, '']));
    expect(parse({ ...OUTPUT, files })).toEqual({ ok: false, reason: 'files: custom' });
  });
});

describe('parseJobResult', () => {
  it('accepts a result with logs and the end of stderr', () => {
    const result: JobResult = { key: KEY, kind: 'render', failed: 'crashed (exit 1)', errors: [], logs: { 'genara/a': ['warn: x'] }, stderr: 'TypeError: y' };
    expect(parseJobResult(JSON.stringify(result))).toEqual({ ok: true, value: result });
  });

  it('refuses a result without a usable key', () => {
    expect(parseJobResult(JSON.stringify({ key: '../x', kind: 'render', errors: [], logs: {} }))).toEqual({ ok: false, reason: 'key: invalid_format' });
  });

  it('accepts an output that carries logs', () => {
    expect(parse({ ...OUTPUT, logs: { 'genara/a': [] } }).ok).toBe(true);
  });
});

describe('parseJobRequest', () => {
  it('accepts a key, a known kind and the access of the job', () => {
    expect(parseJobRequest({ key: KEY, kind: 'transition', access: ACCESS })).toEqual({ key: KEY, kind: 'transition', access: ACCESS });
  });

  it.each([
    [{ key: '../x', kind: 'render', access: ACCESS }],
    [{ key: KEY, kind: 'export', access: ACCESS }],
    [{ key: KEY, kind: 'render' }],
    [{ key: KEY, kind: 'render', access: { ...ACCESS, endpoint: 'not a url' } }],
    [null],
  ])('refuses %p', (data) => {
    expect(parseJobRequest(data)).toBeNull();
  });
});
