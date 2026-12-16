import { afterEach, describe, expect, test } from 'bun:test';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { buildConciseValue, offersResponseFormat, encodeAsToonIfShorter, shapeAnswer } from '../src/index';
import { createServer, parseJsonOrToon, sessionBackend } from './support';

const backend = sessionBackend({ apiBase: 'https://app.genara.io', sessionId: 's' });

async function call(handler: ReturnType<typeof createMcpHandler>, name: string, args: Record<string, unknown>) {
  const response = await handler.fetch(
    new Request('http://127.0.0.1:8009/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    }),
  );
  const body = await response.text();
  const frame = body.split('\n').find((line) => line.startsWith('data:'));
  return (JSON.parse(frame ? frame.slice(5) : body) as { result: { content: { text: string }[] } }).result.content[0]!.text;
}

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const answerWith = (body: unknown) => {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push(`${init?.method ?? 'GET'} ${String(input)}`);
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return seen;
};

describe('buildConciseValue', () => {
  test('drops long texts and timestamps and cuts objects two levels deep to their ids and names', () => {
    const project = {
      id: 'p-1',
      name: 'Shop',
      description: 'A long text',
      createdAt: '2026-12-07T00:00:00Z',
      services: [{ id: 's-1', name: 'orders', baseUrl: '/orders', endpoints: [{ id: 'e-1', method: 'GET', path: '/', summary: 'x', responses: [{ code: 200 }] }] }],
    };
    expect(buildConciseValue(project)).toEqual({
      id: 'p-1',
      name: 'Shop',
      services: [{ id: 's-1', name: 'orders', baseUrl: '/orders', endpoints: [{ id: 'e-1', method: 'GET', path: '/' }] }],
    });
  });

  test('keeps the fields of the items of a top-level list and drops nested objects that keep nothing', () => {
    expect(buildConciseValue([{ id: 'a', meta: { notes: [{ text: 'x' }] }, tags: ['t'] }])).toEqual([{ id: 'a', meta: { notes: [] }, tags: ['t'] }]);
    expect(buildConciseValue('plain')).toBe('plain');
  });
});

describe('shapeAnswer', () => {
  const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });

  test('leaves an error, several blocks and text that is not JSON as they are', () => {
    const failed = { ...text('{"description":"x"}'), isError: true };
    expect(shapeAnswer(failed)).toBe(failed);
    const two = { content: [{ type: 'text' as const, text: '{}' }, { type: 'text' as const, text: '{}' }] };
    expect(shapeAnswer(two)).toBe(two);
    const prose = text('refused: no');
    expect(shapeAnswer(prose)).toBe(prose);
  });

  test('takes a tool of its own shaper', () => {
    expect(shapeAnswer(text('{"a":1,"b":2}'), () => ({ a: 1 })).content[0]!.text).toBe('{"a":1}');
  });
});

describe('encodeAsToonIfShorter', () => {
  const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });
  const buildAnswer = (value: unknown) => text(JSON.stringify(value));

  test('sends a list of like objects as a TOON table', () => {
    const rows = [{ id: 's-1', name: 'orders' }, { id: 's-2', name: 'billing' }];
    expect(encodeAsToonIfShorter(text(JSON.stringify(rows))).content[0]!.text).toBe('[2]{id,name}:\n  s-1,orders\n  s-2,billing');
  });

  test('fills a key some items lack with null, so the list stays a table, nested lists too', () => {
    const services = [{ id: 's-1', name: 'orders', baseUrl: '/orders' }, { id: 's-2', name: 'worker' }, { id: 's-3', name: 'billing', baseUrl: '/billing' }];
    const text = encodeAsToonIfShorter(buildAnswer({ services })).content[0]!.text;
    expect(text).toBe('services[3]{id,name,baseUrl}:\n  s-1,orders,/orders\n  s-2,worker,null\n  s-3,billing,/billing');
    expect(parseJsonOrToon(text).services[1]).toEqual({ id: 's-2', name: 'worker' });
  });

  test('leaves items with nested values as they are and keeps the unfilled form when filling would be longer', () => {
    const nested = [{ id: 'a', tags: ['x'] }, { id: 'b' }];
    expect(encodeAsToonIfShorter(buildAnswer(nested)).content[0]!.text).not.toContain('null');
    const disjoint = [{ alpha: 'one' }, { beta: 'two' }, { gamma: 'three' }, { delta: 'four' }];
    expect(encodeAsToonIfShorter(buildAnswer(disjoint)).content[0]!.text).not.toContain('null');
  });

  test('keeps JSON when TOON is not clearly shorter', () => {
    const nested = JSON.stringify({ a: [{ b: [{ c: 1 }] }] });
    expect(encodeAsToonIfShorter(text(nested)).content[0]!.text).toBe(nested);
    expect(encodeAsToonIfShorter(text('{}')).content[0]!.text).toBe('{}');
  });

  test('leaves an error, prose and a bare value as they are', () => {
    const failed = { ...text('[{"id":"a"},{"id":"b"}]'), isError: true };
    expect(encodeAsToonIfShorter(failed)).toBe(failed);
    const prose = text('refused: no');
    expect(encodeAsToonIfShorter(prose)).toBe(prose);
    const bare = text('"just text"');
    expect(encodeAsToonIfShorter(bare)).toBe(bare);
  });
});

describe('responseFormat on a tool', () => {
  test('answers in full by default and concise on request, without sending the parameter on', async () => {
    const handler = createMcpHandler(() => createServer(backend));
    const seen = answerWith({ data: [{ id: 'p-1', name: 'Shop', slug: 'shop', description: 'Long text' }] });
    expect(parseJsonOrToon(await call(handler, 'list_projects', {}))).toEqual([{ id: 'p-1', name: 'Shop', slug: 'shop', description: 'Long text' }]);
    expect(parseJsonOrToon(await call(handler, 'list_projects', { responseFormat: 'concise' }))).toEqual([{ id: 'p-1', name: 'Shop', slug: 'shop' }]);
    expect(seen.every((line) => !line.includes('responseFormat'))).toBe(true);
  });

  test('shapes a project tool, bound to one project too', async () => {
    const service = { id: 's-1', name: 'orders', description: 'Takes orders', createdAt: '2026-12-07T00:00:00Z' };
    answerWith([service]);
    const open = createMcpHandler(() => createServer(backend));
    expect(parseJsonOrToon(await call(open, 'list_services', { projectId: 'p-1', responseFormat: 'concise' }))).toEqual([{ id: 's-1', name: 'orders' }]);
    const bound = createMcpHandler(() => createServer(backend, { projects: ['p-1'] }));
    expect(parseJsonOrToon(await call(bound, 'list_services', { responseFormat: 'concise' }))).toEqual([{ id: 's-1', name: 'orders' }]);
  });
});

describe('which tools take responseFormat', () => {
  test('every tool but help, whoami and the delete, remove and unlink tools', async () => {
    const handler = createMcpHandler(() => createServer(backend));
    const response = await handler.fetch(
      new Request('http://127.0.0.1:8009/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    );
    const body = await response.text();
    const frame = body.split('\n').find((line) => line.startsWith('data:'));
    const tools = (JSON.parse(frame ? frame.slice(5) : body) as { result: { tools: { name: string; inputSchema: { properties?: Record<string, { description?: string }> } }[] } }).result.tools;
    const without = tools.filter((tool) => !tool.inputSchema.properties?.responseFormat).map((tool) => tool.name);
    // Names of tools that only confirm a deletion: delete_x, remove_x, unlink_x.
    expect(without.every((name) => name === 'help' || name === 'whoami' || /^(delete|remove|unlink)_/.test(name))).toBe(true);
    expect(without).toContain('help');
    expect(without).toContain('delete_service');
    expect(tools.filter((tool) => tool.inputSchema.properties?.responseFormat).every((tool) => offersResponseFormat(tool.name))).toBe(true);
    expect(tools.some((tool) => tool.inputSchema.properties?.responseFormat?.description)).toBe(false);
  });

  test('a delete tool ignores the parameter', async () => {
    expect(offersResponseFormat('delete_service')).toBe(false);
    expect(offersResponseFormat('unlink_database')).toBe(false);
    expect(offersResponseFormat('remove_plugin')).toBe(false);
    expect(offersResponseFormat('list_services')).toBe(true);
  });
});
