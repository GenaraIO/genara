import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { z } from 'zod';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import { buildToolArguments, coerceField, formatToolHelp, formatToolList, readKind, readToolAnswer, toFieldName, toolCommand, type ToolInfo } from '../../lib/cli/commands/tool';
import { createBridge, mcpCommand } from '../../lib/cli/commands/mcp';
import { CliError } from '../../lib/cli/errors';
import type { ToolLink } from '../../lib/cli/tool-link';

// A small server with the shapes the real tools use: a required id, a number, a list of objects, a flag, and a help tool.
function buildFakeServer(): McpServer {
  const server = new McpServer({ name: 'fake', version: '1' }, { instructions: 'fake instructions' });
  server.registerTool(
    'create_service',
    {
      title: 'Create services',
      description: 'Adds services.',
      inputSchema: {
        projectId: z.string().describe('Project id.'),
        services: z.array(z.object({ name: z.string() })).describe('The services.'),
        count: z.number().optional(),
        dryRun: z.boolean().optional(),
        tags: z.array(z.string()).optional(),
      },
    },
    async (args) => ({ content: [{ type: 'text' as const, text: JSON.stringify(args) }] }),
  );
  server.registerTool('fail', { description: 'Always refuses.', inputSchema: {} }, async () => ({ content: [{ type: 'text' as const, text: 'refused: no' }], isError: true }));
  server.registerTool('help', { inputSchema: { topic: z.string().optional() } }, async ({ topic }) => ({ content: [{ type: 'text' as const, text: topic === 'create_service' ? 'Long text about services.' : 'no long help' }] }));
  return server;
}

async function openFakeLink(): Promise<ToolLink> {
  const server = buildFakeServer();
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

const capture = async (run: () => Promise<void>): Promise<string[]> => {
  const lines: string[] = [];
  const realLog = console.log;
  console.log = (line: unknown) => void lines.push(String(line));
  try {
    await run();
  } finally {
    console.log = realLog;
  }
  return lines;
};

describe('field coercion', () => {
  const schema = { type: 'object', properties: { id: { type: 'string' }, n: { type: 'integer' }, on: { type: 'boolean' }, tags: { type: 'array', items: { type: 'string' } }, body: { type: 'object' }, maybe: { anyOf: [{ type: 'number' }, { type: 'null' }] } }, required: ['id'] };

  it('reads the kind from type, type lists and unions', () => {
    expect(readKind({ type: 'string' })).toBe('string');
    expect(readKind({ type: ['null', 'integer'] })).toBe('integer');
    expect(readKind({ anyOf: [{ type: 'null' }, { type: 'array' }] })).toBe('array');
    expect(readKind({})).toBe('string');
    expect(toFieldName('project-id')).toBe('projectId');
  });

  it('parses numbers, booleans, lists and objects, and refuses what does not fit', () => {
    expect(coerceField('n', { type: 'integer' }, '3')).toBe(3);
    expect(coerceField('on', { type: 'boolean' }, true)).toBe(true);
    expect(coerceField('on', { type: 'boolean' }, 'false')).toBe(false);
    expect(coerceField('tags', { type: 'array' }, 'a, b')).toEqual(['a', 'b']);
    expect(coerceField('tags', { type: 'array' }, '[{"x":1}]')).toEqual([{ x: 1 }]);
    expect(coerceField('body', { type: 'object' }, '{"a":1}')).toEqual({ a: 1 });
    expect(coerceField('id', { type: 'string' }, 'x')).toBe('x');
    expect(() => coerceField('n', { type: 'number' }, 'many')).toThrow('needs a number');
    expect(() => coerceField('id', { type: 'string' }, true)).toThrow('needs a value');
    expect(() => coerceField('on', { type: 'boolean' }, 'maybe')).toThrow('is not JSON');
    expect(() => coerceField('body', { type: 'object' }, 'x'.repeat(70))).toThrow('…');
  });

  it('merges --input (text or @file) under the --field options and checks the required ones', () => {
    expect(buildToolArguments(schema, { tool: 'x', json: true, id: 'a', n: '2', 'tags': 'p,q' })).toEqual({ id: 'a', n: 2, tags: ['p', 'q'] });
    expect(buildToolArguments(schema, { input: '{"id":"a","n":1}', n: '5' })).toEqual({ id: 'a', n: 5 });
    expect(buildToolArguments(schema, { input: '@args.json' }, () => '{"id":"from-file"}')).toEqual({ id: 'from-file' });
    expect(() => buildToolArguments(schema, { input: '[1]' })).toThrow('must be a JSON object');
    expect(() => buildToolArguments(schema, { id: 'a', nope: '1' })).toThrow('unknown field --nope');
    expect(() => buildToolArguments(schema, {})).toThrow('missing --id');
    try {
      buildToolArguments({ type: 'object' }, { x: '1' });
      throw new Error('accepted');
    } catch (error) {
      expect((error as CliError).hint).toContain('no fields');
    }
  });

  it('formats help with required fields in the usage line and the answer for --json', () => {
    const tool: ToolInfo = { name: 't', title: 'T', description: 'Does t.', inputSchema: schema };
    const text = formatToolHelp(tool, 'More.');
    expect(text).toContain('Usage: genara tool t --id <string> [options]');
    expect(text).toContain('--n <integer>');
    expect(text).toContain('(optional)');
    expect(text).toContain('JSON list of string');
    expect(text).toContain('JSON object');
    expect(text.endsWith('More.')).toBe(true);
    expect(formatToolHelp({ name: 'e', inputSchema: {} })).toContain('(none)');
    expect(formatToolList([tool])).toEqual(['  t                             T']);
    expect(readToolAnswer({ structuredContent: { a: 1 } })).toEqual({ a: 1 });
    expect(readToolAnswer({ content: [{ type: 'text', text: '{"b":2}' }] })).toEqual({ b: 2 });
    expect(readToolAnswer({ content: [{ type: 'text', text: 'plain' }, { type: 'image' }] })).toEqual({ text: 'plain\n[image]' });
  });
});

describe('genara tool', () => {
  let link: ToolLink;
  beforeAll(async () => {
    link = await openFakeLink();
  });
  afterAll(async () => {
    await link.close();
  });

  it('prints the command help without a name', async () => {
    const lines = await capture(() => toolCommand({}, { link }));
    expect(lines[0]).toContain('genara tool: list and call');
    expect(await capture(() => toolCommand({ tool: 'list', help: true }, { link }))).toEqual(lines);
  });

  it('lists the tools, as JSON too', async () => {
    const lines = (await capture(() => toolCommand({ tool: 'list' }, { link }))).join('\n').split('\n');
    expect(lines).toEqual(['  create_service                Create services', '  fail', '  help']);
    const json = await capture(() => toolCommand({ tool: 'list', json: true }, { link }));
    expect(JSON.parse(json.join(''))).toEqual([
      { name: 'create_service', title: 'Create services', description: 'Adds services.' },
      { name: 'fail', title: null, description: 'Always refuses.' },
      { name: 'help', title: null, description: null },
    ]);
  });

  it('shows the fields of one tool, with the long help when the server has one', async () => {
    const text = (await capture(() => toolCommand({ tool: 'create_service', help: true }, { link }))).join('\n');
    expect(text).toContain('--projectId <string>');
    expect(text).toContain('--services <JSON list of object>');
    expect(text).toContain('Project id.');
    expect(text.endsWith('Long text about services.')).toBe(true);
    const bare = (await capture(() => toolCommand({ tool: 'fail', help: true }, { link }))).join('\n');
    expect(bare.endsWith('--json                      Print the answer as JSON.')).toBe(true);
  });

  it('calls a tool with coerced fields and prints its text, or JSON', async () => {
    const lines = await capture(() => toolCommand({ tool: 'create_service', 'project-id': 'p1', services: '[{"name":"orders"}]', count: '2', 'dry-run': 'true', tags: 'a,b' }, { link }));
    expect(JSON.parse(lines.join(''))).toEqual({ projectId: 'p1', services: [{ name: 'orders' }], count: 2, dryRun: true, tags: ['a', 'b'] });
    const json = await capture(() => toolCommand({ tool: 'create_service', json: true, input: '{"projectId":"p2","services":[]}' }, { link }));
    expect(JSON.parse(json.join(''))).toEqual({ projectId: 'p2', services: [] });
  });

  it('turns a refused call and an unknown tool into CLI errors', async () => {
    await expect(toolCommand({ tool: 'fail' }, { link })).rejects.toMatchObject({ code: 'tool_error', message: 'refused: no' });
    await expect(toolCommand({ tool: 'nope' }, { link })).rejects.toBeInstanceOf(CliError);
  });
});

describe('genara mcp bridge', () => {
  it('lists the tools of the link under their schemas, keeps the instructions and hands calls through', async () => {
    const link = await openFakeLink();
    const bridge = await createBridge(link);
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await bridge.connect(serverSide);
    const client = new Client({ name: 'editor', version: '1' });
    await client.connect(clientSide);
    try {
      expect(client.getInstructions()).toBe('fake instructions');
      const tools = (await client.listTools()).tools;
      expect(tools.map((tool) => tool.name)).toEqual(['create_service', 'fail', 'help']);
      expect(tools[0]?.inputSchema.required).toEqual(['projectId', 'services']);
      const answer = await client.callTool({ name: 'create_service', arguments: { projectId: 'p', services: [] } });
      expect((answer.content as { text: string }[])[0]?.text).toBe('{"projectId":"p","services":[]}');
      const refused = await client.callTool({ name: 'fail', arguments: {} });
      expect(refused.isError).toBe(true);
    } finally {
      await client.close();
      await bridge.close();
      await link.close();
    }
  });

  it('runs the bridge on a given transport until the other side hangs up', async () => {
    const link = await openFakeLink();
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    const running = mcpCommand({ link, transport: async () => serverSide });
    const client = new Client({ name: 'editor', version: '1' });
    await client.connect(clientSide);
    expect((await client.listTools()).tools).toHaveLength(3);
    await client.close();
    await expect(running).resolves.toBeUndefined();
    await link.close();
  });
});
