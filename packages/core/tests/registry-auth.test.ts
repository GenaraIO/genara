import { afterEach, beforeEach, describe, expect, it, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildReadRoute, buildRegistryAuth } from '../src/plugins/registry';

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

describe('the stored id of a registry plugin', () => {
  it('comes from the catalog row of its display path, and a uuid pin stays as it is', async () => {
    const { readStoredArtifactId, setRegistryFetch } = await import('../src/plugins/registry');
    const calls: string[] = [];
    setRegistryFetch(async (input) => {
      calls.push(input);
      return new Response(JSON.stringify([{ id: 'genara/zod', path: 'genara/zod', version: '1.0.0', artifactId: '027bd348-7ed2-4d31-8ab2-e85d5cf965a9/zod' }]), { status: 200 });
    });
    try {
      expect(await readStoredArtifactId('genara/zod')).toBe('027bd348-7ed2-4d31-8ab2-e85d5cf965a9/zod');
      expect(await readStoredArtifactId('027bd348-7ed2-4d31-8ab2-e85d5cf965a9/zod')).toBe('027bd348-7ed2-4d31-8ab2-e85d5cf965a9/zod');
      expect(calls.filter((call) => call.endsWith('/catalog'))).toHaveLength(1);
    } finally {
      setRegistryFetch(null);
    }
  });
});
