import { afterEach, describe, expect, test } from 'bun:test';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer, parseJsonOrToon } from './support';
import { sessionBackend, type Backend } from './support';
import * as api from '../src/index';

const credentials = {
  apiBase: 'https://app.genara.io',
  sessionId: 'test-session',
  userId: 'user-1',
  email: 'someone@example.com',
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Call = { method: string; url: string; body?: unknown };

function stub(answers: Record<string, { status: number; body: unknown }>) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? 'GET';
    calls.push({ method, url: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = answers[`${method} ${url.pathname}`] ?? { status: 404, body: { code: 'ERR_NOT_FOUND' } };
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return calls;
}

async function callTool(handler: ReturnType<typeof createMcpHandler>, name: string, args: Record<string, unknown>) {
  const response = await handler.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
  );
  const text = await response.text();
  const frame = text.split('\n').find((line) => line.startsWith('data:'));
  const parsed = JSON.parse(frame ? frame.slice(5) : text) as {
    result?: { isError?: boolean; content?: { text: string }[] };
  };
  return {
    isError: parsed.result?.isError === true,
    text: (parsed.result?.content ?? []).map((block) => block.text).join('\n'),
  };
}

async function toolNames(handler: ReturnType<typeof createMcpHandler>) {
  const response = await handler.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    }),
  );
  const text = await response.text();
  const frame = text.split('\n').find((line) => line.startsWith('data:'));
  const parsed = JSON.parse(frame ? frame.slice(5) : text) as { result: { tools: { name: string }[] } };
  return parsed.result.tools.map((tool) => tool.name);
}

const handler = createMcpHandler(() => createServer(sessionBackend(credentials)));
const CODEGEN = '/api/code-generator-service';

describe('export tools', () => {
  test('export_project starts a ZIP export, never naming a repository', async () => {
    const calls = stub({ [`POST ${CODEGEN}/p-1/export`]: { status: 202, body: { exportId: 'ex-1', status: 'queued' } } });
    const { text } = await callTool(handler, 'export_project', { projectId: 'p-1' });
    expect(calls).toEqual([{ method: 'POST', url: `${CODEGEN}/p-1/export`, body: {} }]);
    expect(parseJsonOrToon(text)).toEqual({ exportId: 'ex-1', status: 'queued' });
  });

  test('get_export of a running export reports its phase and asks for nothing else', async () => {
    const calls = stub({
      [`GET ${CODEGEN}/exports/ex-1`]: {
        status: 200,
        body: { id: 'ex-1', projectId: 'p-1', status: 'running', phase: 'generate', startedAt: '2026-10-02T00:00:00Z' },
      },
    });
    const { text } = await callTool(handler, 'get_export', { projectId: 'p-1', exportId: 'ex-1' });
    expect(parseJsonOrToon(text)).toEqual({ id: 'ex-1', status: 'running', phase: 'generate' });
    expect(calls).toHaveLength(1);
  });

  test('get_export of a ready export adds the file count from the history', async () => {
    stub({
      [`GET ${CODEGEN}/exports/ex-1`]: {
        status: 200,
        body: { id: 'ex-1', projectId: 'p-1', status: 'ready', filename: 'demo.zip', byteSize: 2048, startedAt: 'x' },
      },
      [`GET ${CODEGEN}/p-1/exports`]: { status: 200, body: { runs: [{ id: 'ex-0' }, { id: 'ex-1', fileCount: 42 }] } },
    });
    const { text } = await callTool(handler, 'get_export', { projectId: 'p-1', exportId: 'ex-1' });
    expect(parseJsonOrToon(text)).toEqual({
      id: 'ex-1',
      status: 'ready',
      filename: 'demo.zip',
      byteSize: 2048,
      fileCount: 42,
      download: "on the project's export page",
    });
  });

  test('a failed export names its error code', async () => {
    stub({
      [`GET ${CODEGEN}/exports/ex-2`]: {
        status: 200,
        body: { id: 'ex-2', projectId: 'p-1', status: 'failed', errorCode: 'ERR_EXPORT_FAILED', startedAt: 'x' },
      },
    });
    const { text } = await callTool(handler, 'get_export', { projectId: 'p-1', exportId: 'ex-2' });
    expect(parseJsonOrToon(text)).toEqual({ id: 'ex-2', status: 'failed', errorCode: 'ERR_EXPORT_FAILED' });
  });

  // The plugins' logs are the caller's own run: handed through as code-generator-service sent them.
  test('a finished export hands through what its plugins logged', async () => {
    const runOutput = { state: 'available', logs: { 'genara/a': ['error: apply failed — boom'] }, crashed: 'crashed (exit 1)' };
    stub({
      [`GET ${CODEGEN}/exports/ex-2`]: {
        status: 200,
        body: { id: 'ex-2', projectId: 'p-1', status: 'failed', errorCode: 'ERR_EXPORT_FAILED', startedAt: 'x', runOutput },
      },
    });
    const { text } = await callTool(handler, 'get_export', { projectId: 'p-1', exportId: 'ex-2' });
    expect(parseJsonOrToon(text)).toEqual({ id: 'ex-2', status: 'failed', errorCode: 'ERR_EXPORT_FAILED', runOutput });
  });

  test('get_export puts what the plugins warned about first, before the run and its logs', async () => {
    const logs = { 'genara/nestjs': ['info: 2 module(s)', 'warn: 0 route(s) reachable'], 'genara/sqlite': ['warn: no table'] };
    stub({
      [`GET ${CODEGEN}/exports/ex-3`]: {
        status: 200,
        body: { id: 'ex-3', projectId: 'p-1', status: 'running', startedAt: 'x', runOutput: { state: 'available', logs } },
      },
    });
    const { text } = await callTool(handler, 'get_export', { projectId: 'p-1', exportId: 'ex-3' });
    const answer = parseJsonOrToon(text);
    expect(Object.keys(answer)[0]).toBe('warnings');
    expect(answer.warnings).toEqual([
      { plugin: 'genara/nestjs', message: '0 route(s) reachable' },
      { plugin: 'genara/sqlite', message: 'no table' },
    ]);
  });

  test('an expired runOutput carries no warnings', async () => {
    stub({
      [`GET ${CODEGEN}/exports/ex-4`]: {
        status: 200,
        body: { id: 'ex-4', projectId: 'p-1', status: 'running', startedAt: 'x', runOutput: { state: 'expired' } },
      },
    });
    const { text } = await callTool(handler, 'get_export', { projectId: 'p-1', exportId: 'ex-4' });
    expect(parseJsonOrToon(text)).toEqual({ id: 'ex-4', status: 'running', runOutput: { state: 'expired' } });
  });

  test('a token without code-generator-service:write is refused, not crashed', async () => {
    stub({ [`POST ${CODEGEN}/p-1/export`]: { status: 403, body: { code: 'ERR_FORBIDDEN' } } });
    const { isError } = await callTool(handler, 'export_project', { projectId: 'p-1' });
    expect(isError).toBe(true);
  });

  test('a deployment without a route to code-generator-service registers neither tool', async () => {
    const withoutCodegen: Backend = { ...sessionBackend(credentials), codegen: undefined };
    const names = await toolNames(createMcpHandler(() => createServer(withoutCodegen)));
    expect(names).not.toContain('export_project');
    expect(names).not.toContain('get_export');
    expect(names).toContain('list_plugins');
  });

  test('the api refuses plainly when no code-generator route exists', async () => {
    const withoutCodegen: Backend = { ...sessionBackend(credentials), codegen: undefined };
    await expect(api.startExport(withoutCodegen, 'p-1')).rejects.toThrow('no route to code-generator-service');
  });
});
