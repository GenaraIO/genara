import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildReadRoute, buildRegistryAuth } from '../../lib/plugins/registry';

const env = { ...process.env };
let home = '';

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'genara-registry-auth-'));
  delete process.env.GENARA_REGISTRY_TOKEN;
  delete process.env.GENARA_PAT;
  process.env.GENARA_CREDENTIALS_FILE = path.join(home, 'credentials.json');
});

afterEach(() => {
  process.env = { ...env };
  rmSync(home, { recursive: true, force: true });
});

test('GENARA_REGISTRY_TOKEN wins over every stored credential', () => {
  process.env.GENARA_REGISTRY_TOKEN = 'genara_pat_ci';
  writeFileSync(process.env.GENARA_CREDENTIALS_FILE!, JSON.stringify({ apiBase: 'https://app.test', sessionId: 'sid' }));

  expect(buildRegistryAuth()).toEqual({ authorization: 'Bearer genara_pat_ci' });
});

test('a stored personal access token travels as bearer', () => {
  writeFileSync(process.env.GENARA_CREDENTIALS_FILE!, JSON.stringify({ apiBase: 'https://app.test', pat: 'genara_pat_me' }));

  expect(buildRegistryAuth()).toEqual({ authorization: 'Bearer genara_pat_me' });
});

test('a stored session travels as the front-door cookie', () => {
  writeFileSync(process.env.GENARA_CREDENTIALS_FILE!, JSON.stringify({ apiBase: 'https://app.test', sessionId: 'sid-1' }));

  expect(buildRegistryAuth()).toEqual({ cookie: '__Host-sessionId=sid-1' });
});

test('nobody signed in: no header, the registry answers 401 itself', () => {
  expect(buildRegistryAuth()).toEqual({});
});

test('a read goes to /public without credentials and to the signed-in route with them', () => {
  expect(buildReadRoute('/catalog')).toBe('/public/catalog');
  expect(buildReadRoute('/artifacts/ns/name/1.0.0', { authorization: 'Bearer x' })).toBe('/artifacts/ns/name/1.0.0');
  process.env.GENARA_REGISTRY_TOKEN = 'genara_pat_ci';
  expect(buildReadRoute('/catalog')).toBe('/catalog');
});
