import { afterEach, describe, expect, test } from 'bun:test';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer, parseJsonOrToon } from './support';
import { sessionBackend } from './support';
import { getVersion, listHistory, listVersions, restoreVersion } from '../src/index';

const credentials = { apiBase: 'https://app.genara.io', sessionId: 'test-session', userId: 'user-1', email: 'someone@example.com' };

const handler = createMcpHandler(() => createServer(sessionBackend(credentials)));

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.GENARA_HISTORY_URL;
});

type Call = { method: string; path: string; body?: Record<string, unknown> };

const PROJECT = '0b6f2a3e-4c5d-4e6f-8a7b-000000000001';

function stubHistoryService(answer: { status: number; body: unknown }) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    calls.push({
      method: init?.method ?? 'GET',
      path: url.pathname.replace('/api/history-service', '') + url.search,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

async function callTool(name: string, args: Record<string, unknown>) {
  const response = await handler.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
  );
  const text = await response.text();
  const frame = text.split('\n').find((line) => line.startsWith('data:'));
  const parsed = JSON.parse(frame ? frame.slice(5) : text) as { result?: { isError?: boolean; content?: { text: string }[] } };
  return { isError: parsed.result?.isError === true, text: (parsed.result?.content ?? []).map((block) => block.text).join('\n') };
}

const row = (extra: Record<string, unknown> = {}) => ({
  id: 'row-1',
  projectId: PROJECT,
  entityType: 'SERVICE',
  entityId: 's-1',
  entityName: 'Orders',
  version: 2,
  action: 'UPDATED',
  actorId: 'user-1',
  personalAccessToken: null,
  description: 'changed service Orders',
  diff: null,
  revertedToVersion: null,
  correlationId: null,
  createdAt: '2026-11-26T10:00:00.000Z',
  ...extra,
});

describe('history tools', () => {
  test('list_history asks the feed with the filters and drops what a model never needs', async () => {
    const calls = stubHistoryService({
      status: 200,
      body: [row({ personalAccessToken: 'claude', diff: [{ field: 'name' }], revertedToVersion: 1 }), row({ entityName: null, actorId: null, description: '' })],
    });
    const { isError, text } = await callTool('list_history', { projectId: PROJECT, entityType: 'SERVICE', entityId: 's-1', actorId: 'user-1', limit: 5 });

    expect(isError).toBe(false);
    expect(calls).toEqual([{ method: 'GET', path: `/feed?projectId=${PROJECT}&entityType=SERVICE&entityId=s-1&actorId=user-1&limit=5` }]);
    const [first, second] = parseJsonOrToon(text) as Record<string, unknown>[];
    expect(first).toEqual({
      entityType: 'SERVICE',
      entityId: 's-1',
      entityName: 'Orders',
      version: 2,
      action: 'UPDATED',
      actorId: 'user-1',
      viaToken: 'claude',
      description: 'changed service Orders',
      diff: [{ field: 'name' }],
      revertedToVersion: 1,
      createdAt: '2026-11-26T10:00:00.000Z',
    });
    expect(second).toEqual({ entityType: 'SERVICE', entityId: 's-1', version: 2, action: 'UPDATED', createdAt: '2026-11-26T10:00:00.000Z' });
  });

  test('list_history without a filter sends only the project', async () => {
    const calls = stubHistoryService({ status: 200, body: [] });
    await callTool('list_history', { projectId: PROJECT });
    expect(calls).toEqual([{ method: 'GET', path: `/feed?projectId=${PROJECT}` }]);
  });

  test('list_versions asks one entity and leaves the diff out', async () => {
    const calls = stubHistoryService({ status: 200, body: [row({ version: 3, diff: [{ field: 'name' }] }), row()] });
    const { text } = await callTool('list_versions', { projectId: PROJECT, entityType: 'SERVICE', entityId: 's-1' });

    expect(calls).toEqual([{ method: 'GET', path: `/versions?projectId=${PROJECT}&entityType=SERVICE&entityId=s-1` }]);
    expect((parseJsonOrToon(text) as Record<string, unknown>[]).map((entry) => entry.version)).toEqual([3, 2]);
    expect(text).not.toContain('diff');
  });

  test('get_version returns the state of that version', async () => {
    const calls = stubHistoryService({ status: 200, body: row({ state: { name: 'Orders' } }) });
    const { text } = await callTool('get_version', { projectId: PROJECT, entityType: 'SERVICE', entityId: 's-1', version: 2 });

    expect(calls).toEqual([{ method: 'GET', path: `/version?projectId=${PROJECT}&entityType=SERVICE&entityId=s-1&version=2` }]);
    expect(parseJsonOrToon(text)).toMatchObject({ version: 2, state: { name: 'Orders' } });
  });

  test('get_version answers state null when the row holds none', async () => {
    stubHistoryService({ status: 200, body: row({ action: 'DELETED' }) });
    const { text } = await callTool('get_version', { projectId: PROJECT, entityType: 'SERVICE', entityId: 's-1', version: 2 });
    expect(parseJsonOrToon(text)).toMatchObject({ action: 'DELETED', state: null });
  });

  test('restore_version posts the version and answers the new one, not the whole state', async () => {
    const calls = stubHistoryService({
      status: 200,
      body: { entityType: 'ENDPOINT', entityId: 'e/1', restoredFromVersion: 1, newVersion: 4, state: { secret: 'x' } },
    });
    const { isError, text } = await callTool('restore_version', { projectId: PROJECT, entityType: 'ENDPOINT', entityId: 'e/1', version: 1 });

    expect(isError).toBe(false);
    expect(calls).toEqual([{ method: 'POST', path: `/${PROJECT}/history/ENDPOINT/e%2F1/restore`, body: { version: 1 } }]);
    expect(parseJsonOrToon(text)).toEqual({ entityType: 'ENDPOINT', entityId: 'e/1', restoredFromVersion: 1, newVersion: 4 });
  });

  test('a refusal comes back as refused', async () => {
    stubHistoryService({ status: 403, body: { code: 'ERR_UNAUTHORIZED_PROJECT_ACCESS' } });
    const { isError, text } = await callTool('restore_version', { projectId: PROJECT, entityType: 'SERVICE', entityId: 's-1', version: 1 });
    expect(isError).toBe(true);
    expect(text.startsWith('refused:')).toBe(true);
  });

  test('a deployment without a route to history-service does not register the four tools', () => {
    const backend = { who: { apiBase: 'https://app.genara.io' }, request: async () => ({}) } as never;
    const registered: string[] = [];
    createServer(backend, undefined, registered);
    expect(registered).toContain('list_plugins');
    for (const name of ['list_history', 'list_versions', 'get_version', 'restore_version']) expect(registered).not.toContain(name);
  });

  test('without a route the api functions fail as 503 instead of crashing', async () => {
    const backend = { who: { apiBase: 'https://app.genara.io' }, request: async () => ({}) } as never;
    await expect(listHistory(backend, PROJECT, {})).rejects.toMatchObject({ status: 503 });
    await expect(listVersions(backend, PROJECT, 'SERVICE', 's-1')).rejects.toMatchObject({ status: 503 });
    await expect(getVersion(backend, PROJECT, 'SERVICE', 's-1', 1)).rejects.toMatchObject({ status: 503 });
    await expect(restoreVersion(backend, PROJECT, 'SERVICE', 's-1', 1)).rejects.toMatchObject({ status: 503 });
  });

});
