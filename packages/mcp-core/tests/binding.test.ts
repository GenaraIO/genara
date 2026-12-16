import { afterEach, describe, expect, test } from 'bun:test';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer, sessionBackend, parseJsonOrToon } from './support';

const backend = sessionBackend({ apiBase: 'https://app.genara.io', sessionId: 's' });

async function call(handler: ReturnType<typeof createMcpHandler>, method: string, params?: unknown) {
  const response = await handler.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  const body = await response.text();
  const frame = body.split('\n').find((line) => line.startsWith('data:'));
  return JSON.parse(frame ? frame.slice(5) : body) as { result: { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean } };
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('registration options', () => {
  test('drops the token scope sentences and takes its own list_projects text when asked', async () => {
    const handler = createMcpHandler(() => createServer(backend, { scopeSentences: false, projectsText: 'Every project of this installation.' }));
    const tools = (await call(handler, 'tools/list')).result.tools as { name: string; description: string }[];
    // A scope sentence starts "Needs the <service>:"; no description may keep one.
    expect(tools.filter((tool) => /Needs the [a-z-]+:/.test(tool.description))).toEqual([]);
    expect(tools.find((tool) => tool.name === 'list_projects')?.description).toBe('Every project of this installation.');
    const help = await call(handler, 'tools/call', { name: 'help', arguments: { topic: 'restore_version' } });
    expect(help.result.content?.[0]?.text).not.toContain('Needs the');
  });

  test('lists only the projects of the binding', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ data: [{ id: 'p-1', slug: 'one', name: 'One' }, { id: 'p-3', slug: 'three', name: 'Three' }] }), {
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const handler = createMcpHandler(() => createServer(backend, { projects: ['p-1', 'p-2'] }));
    const { result } = await call(handler, 'tools/call', { name: 'list_projects', arguments: {} });
    expect(parseJsonOrToon(result.content![0]!.text).map((project: { id: string }) => project.id)).toEqual(['p-1']);
  });

  test('refuses a project outside the binding before any request leaves', async () => {
    const handler = createMcpHandler(() => createServer(backend, { projects: ['p-1', 'p-2'] }));
    const { result } = await call(handler, 'tools/call', { name: 'get_project', arguments: { projectId: 'p-9' } });
    expect(result.isError).toBe(true);
    expect(result.content?.[0]?.text).toContain('"p-9" is not one of them');
  });

  test('leaves out what include refuses', async () => {
    const handler = createMcpHandler(() => createServer(backend, { include: (annotations) => annotations.readOnlyHint === true }));
    const names = (await call(handler, 'tools/list')).result.tools!.map((tool) => tool.name);
    expect(names).toContain('list_services');
    expect(names).not.toContain('create_service');
  });
});
