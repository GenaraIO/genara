import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildReadRoute, buildRegistryAuth, clearExchangedToken, exchangeOidcToken, publishRegistryArtifact, readOidcToken, readRegistryCatalog, setRegistryFetch } from '../src/plugins/registry';

const env = { ...process.env };
let home = '';

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'genara-registry-auth-'));
  delete process.env.GENARA_REGISTRY_TOKEN;
  delete process.env.GENARA_PAT;
  delete process.env.GENARA_OIDC_TOKEN;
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

describe('trusted publishing with GENARA_OIDC_TOKEN', () => {
  const calls: { url: string; headers: Record<string, string>; body: string | undefined }[] = [];
  let exchangeAnswer: () => Response = () => Response.json({ token: 'genara_pat_short', expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), namespaceId: 'ns-1' }, { status: 201 });

  beforeEach(() => {
    calls.length = 0;
    clearExchangedToken();
    process.env.GENARA_REGISTRY_URL = 'https://registry.test';
    process.env.GENARA_OIDC_TOKEN = 'ci.id.token';
    exchangeAnswer = () => Response.json({ token: 'genara_pat_short', expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), namespaceId: 'ns-1' }, { status: 201 });
    setRegistryFetch(async (input, init) => {
      calls.push({ url: input, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body as string | undefined });
      if (input.endsWith('/oidc/token')) return exchangeAnswer();
      if (input.endsWith('/publish')) return Response.json({ artifactId: 'a1', path: 'genara/x', version: '1.0.0' }, { status: 201 });
      return Response.json([{ id: 'genara/x', version: '1.0.0' }]);
    });
  });

  afterEach(() => setRegistryFetch(null));

  test('reads stay anonymous on /public, the identity token never travels as bearer', async () => {
    writeFileSync(process.env.GENARA_CREDENTIALS_FILE!, JSON.stringify({ apiBase: 'https://app.test', pat: 'genara_pat_me' }));

    expect(readOidcToken()).toBe('ci.id.token');
    expect(buildRegistryAuth()).toEqual({});
    await readRegistryCatalog();
    expect(calls.map((call) => call.url)).toEqual(['https://registry.test/public/catalog']);
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  test('a publish trades the identity token once and uploads with the publish token', async () => {
    await publishRegistryArtifact({ id: 'genara/x', version: '1.0.0' }, {});
    await publishRegistryArtifact({ id: 'genara/x', version: '1.0.1' }, {});

    expect(calls.map((call) => call.url)).toEqual(['https://registry.test/oidc/token', 'https://registry.test/publish', 'https://registry.test/publish']);
    expect(JSON.parse(calls[0]!.body!)).toEqual({ token: 'ci.id.token' });
    expect(calls[0]!.headers.authorization).toBeUndefined();
    expect(calls[1]!.headers.authorization).toBe('Bearer genara_pat_short');
  });

  test('a publish token close to expiry is traded again', async () => {
    exchangeAnswer = () => Response.json({ token: 'genara_pat_short', expiresAt: new Date(Date.now() + 30_000).toISOString() }, { status: 201 });

    await exchangeOidcToken('ci.id.token');
    await exchangeOidcToken('ci.id.token');

    expect(calls.filter((call) => call.url.endsWith('/oidc/token'))).toHaveLength(2);
  });

  test('an exchange answer without a token is a bad answer', async () => {
    exchangeAnswer = () => Response.json({}, { status: 201 });

    await expect(exchangeOidcToken('ci.id.token')).rejects.toMatchObject({ code: 'ERR_REGISTRY_BAD_ANSWER' });
  });

  test('a refused exchange surfaces as a registry refusal', async () => {
    exchangeAnswer = () => Response.json({ code: 'ERR_UNAUTHORIZED' }, { status: 401 });

    await expect(publishRegistryArtifact({ id: 'genara/x', version: '1.0.0' }, {})).rejects.toMatchObject({ code: 'ERR_REGISTRY_REJECTED' });
  });

  test('GENARA_REGISTRY_TOKEN wins: no exchange at all', async () => {
    process.env.GENARA_REGISTRY_TOKEN = 'genara_pat_ci';

    expect(readOidcToken()).toBeNull();
    await publishRegistryArtifact({ id: 'genara/x', version: '1.0.0' }, {});
    expect(calls.map((call) => call.url)).toEqual(['https://registry.test/publish']);
    expect(calls[0]!.headers.authorization).toBe('Bearer genara_pat_ci');
  });
});
