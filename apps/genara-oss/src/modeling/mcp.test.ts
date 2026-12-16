import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { parseJsonOrToon } from './parse-json-or-toon';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-mcp-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../server/data');
const { handleMcpRequest } = await import('../../lib/mcp/handler');
const { createLocalBackend, parseRoute } = await import('../../lib/mcp/backend');
const { listToolNames } = await import('../../lib/mcp/server');

type RpcResult = { result?: { tools?: { name: string }[]; content?: { text: string }[]; isError?: boolean; serverInfo?: { name: string } }; error?: { message: string } };

let nextId = 1;

async function post(payload: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return handleMcpRequest(
    new Request('http://127.0.0.1:3000/api/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', host: '127.0.0.1:3000', ...headers },
      body: JSON.stringify(payload),
    }),
  );
}

// The answer is one JSON body or one SSE event; both carry the same JSON-RPC message.
async function readRpc(response: Response): Promise<RpcResult> {
  const text = await response.text();
  const data = text.startsWith('{') ? text : (text.split('\n').find((line) => line.startsWith('data:')) ?? 'data: {}').slice(5);
  return JSON.parse(data) as RpcResult;
}

const rpc = async (method: string, params: Record<string, unknown> = {}) => readRpc(await post({ jsonrpc: '2.0', id: nextId++, method, params }));

const callTool = async (name: string, args: Record<string, unknown> = {}) => {
  const answer = await rpc('tools/call', { name, arguments: args });
  const result = answer.result;
  return { isError: result?.isError === true, text: result?.content?.[0]?.text ?? '' };
};

// The id of the first element a create call made.
const readCreatedId = (text: string): string => (parseJsonOrToon(text) as { results: { id: string }[] }).results[0]!.id;

beforeAll(async () => {
  await prepareData(['genara-db']);
});

describe('mcp route', () => {
  it('answers initialize with the server name', async () => {
    const answer = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(answer.result?.serverInfo?.name).toBe('genara-oss');
  });

  it('lists the tools and leaves out git, access and account tools', async () => {
    const names = ((await rpc('tools/list')).result?.tools ?? []).map((tool) => tool.name);
    expect(names.length).toBe(listToolNames(createLocalBackend()).length);
    expect(names.length).toBeGreaterThan(60);
    for (const name of ['create_service', 'list_services', 'create_project', 'create_table', 'create_enum', 'list_history']) expect(names).toContain(name);
    for (const name of ['get_git_target', 'set_git_target', 'publish_git', 'query_access', 'set_access', 'duplicate_project', 'link_database', 'unlink_bucket']) expect(names).not.toContain(name);
  });

  it('keeps tool descriptions short and hands out the full text through help', async () => {
    const tools = (await rpc('tools/list')).result?.tools as { name: string; description: string }[];
    const plugin = tools.find((tool) => tool.name === 'update_plugin')!;
    expect(plugin.description.length).toBeLessThan(700);
    expect(plugin.description).toContain('databaseIds');
    const topics = parseJsonOrToon((await callTool('help')).text) as { topics: string[] };
    expect(topics.topics).toContain('update_plugin');
    const full = parseJsonOrToon((await callTool('help', { topic: 'update_plugin' })).text) as { text: string };
    expect(full.text.length).toBeGreaterThan(plugin.description.length);
    expect(full.text).toContain('the databases of one group share one file');
    const unknown = parseJsonOrToon((await callTool('help', { topic: 'no_such_tool' })).text) as { text: string | null; topics: string[] };
    expect(unknown.text).toBeNull();
    expect(unknown.topics.length).toBeGreaterThan(10);
  });

  it('creates a project and a service and lists them again', async () => {
    const project = parseJsonOrToon((await callTool('create_project', { name: 'Mcp Shop' })).text) as { id: string; slug: string };
    const service = await callTool('create_service', { projectId: project.slug, services: [{ name: 'orders' }] });
    expect(service.isError).toBe(false);
    const listed = parseJsonOrToon((await callTool('list_services', { projectId: project.id })).text) as { name: string }[];
    expect(listed.map((row) => row.name)).toEqual(['orders']);
  });

  it('answers a rejected write as an error result the model can read', async () => {
    const project = parseJsonOrToon((await callTool('create_project', { name: 'Mcp Rejects' })).text) as { slug: string };
    await callTool('create_service', { projectId: project.slug, services: [{ name: 'orders' }] });
    const again = await callTool('create_service', { projectId: project.slug, services: [{ name: 'orders' }] });
    expect(again.isError).toBe(true);
    expect(parseJsonOrToon(again.text)).toMatchObject({ created: 0, failed: 1, results: [{ name: 'orders', error: expect.any(String) }] });
  });

  it('builds a foreign key from names, keeps column ids on replace and names the reason of a refused table', async () => {
    const project = parseJsonOrToon((await callTool('create_project', { name: 'Mcp Tables' })).text) as { slug: string };
    const projectId = project.slug;
    const database = { id: readCreatedId((await callTool('create_database', { projectId, databases: [{ name: 'library', kind: 'relational' }] })).text) };
    const key = { name: 'id', type: 'uuid', primaryKey: true };
    expect((await callTool('create_table', { projectId, tables: [{ databaseId: database.id, name: 'books', columns: [key] }] })).isError).toBe(false);
    const loans = await callTool('create_table', { projectId, tables: [{ databaseId: database.id, name: 'loans', columns: [key, { name: 'book_id', type: 'uuid' }], foreignKeys: [{ columnIds: ['book_id'], targetTableId: 'books' }] }] });
    expect(loans.isError).toBe(false);
    const loansId = readCreatedId(loans.text);
    const before = parseJsonOrToon((await callTool('list_tables', { projectId })).text) as { id: string; columns: { id: string; name: string }[]; foreignKeys: unknown[] }[];
    const stored = before.find((table) => table.id === loansId)!;
    expect(stored.foreignKeys).toHaveLength(1);
    expect((await callTool('replace_table', { projectId, tableId: loansId, columns: [key, { name: 'book_id', type: 'uuid' }, { name: 'note', type: 'text' }] })).isError).toBe(false);
    const after = (parseJsonOrToon((await callTool('list_tables', { projectId })).text) as typeof before).find((table) => table.id === loansId)!;
    expect(after.columns.find((column) => column.name === 'book_id')!.id).toBe(stored.columns.find((column) => column.name === 'book_id')!.id);
    const refused = await callTool('create_table', { projectId, tables: [{ databaseId: database.id, name: 'nokey', columns: [{ name: 'title', type: 'text' }] }] });
    expect(refused.isError).toBe(true);
    expect(parseJsonOrToon(refused.text).results[0].error).toContain('A table needs a primary key of at least one column');
  });

  it('says plainly that a route nobody answers yet is not available', async () => {
    const project = parseJsonOrToon((await callTool('create_project', { name: 'Mcp Missing' })).text) as { slug: string };
    const { handleApiRequest } = await import('../server/api/router');
    const answer = await handleApiRequest({ method: 'GET', segments: ['project', project.slug, 'no-such-area'], query: new URLSearchParams(), body: {} });
    expect(answer).toEqual({ status: 501, body: { code: 'ERR_NOT_AVAILABLE' } });
  });

  it('answers the variable, rule set, external tool and search tools from the database', async () => {
    const project = parseJsonOrToon((await callTool('create_project', { name: 'Mcp Modules' })).text) as { slug: string };
    const projectId = project.slug;
    expect((await callTool('create_environment_variable', { projectId, variables: [{ key: 'API_TOKEN', kind: 'secret' }] })).isError).toBe(false);
    const variables = parseJsonOrToon((await callTool('list_environment_variables', { projectId })).text) as { key: string }[];
    expect(variables.map((row) => row.key)).toEqual(['API_TOKEN']);

    const set = { id: readCreatedId((await callTool('create_rule_set', { projectId, ruleSets: [{ name: 'Short', fieldType: 'STRING', constraints: { maxLength: 5 } }] })).text) };
    expect(parseJsonOrToon((await callTool('list_rule_sets', { projectId })).text)).toHaveLength(1);
    expect((await callTool('update_rule_set', { projectId, ruleSetId: set.id, description: 'x' })).isError).toBe(false);
    expect((await callTool('delete_rule_set', { projectId, ruleSetId: set.id })).isError).toBe(false);

    const tool = { id: readCreatedId((await callTool('create_external_tool', { projectId, tools: [{ name: 'gitlab' }] })).text) };
    expect(parseJsonOrToon((await callTool('list_external_tools', { projectId })).text)).toHaveLength(1);
    expect((await callTool('update_external_tool', { projectId, id: tool.id, description: 'hosting' })).isError).toBe(false);
    const found = parseJsonOrToon((await callTool('search', { projectId, query: 'api_' })).text) as { type: string; id: string; title: string }[];
    expect(found).toEqual([{ type: 'variable', id: expect.any(String), title: 'API_TOKEN' }]);
    expect((await callTool('delete_external_tool', { projectId, id: tool.id })).isError).toBe(false);
    expect((await callTool('delete_environment_variable', { projectId, variableId: variables.length ? (parseJsonOrToon((await callTool('list_environment_variables', { projectId })).text) as { id: string }[])[0]!.id : '' })).isError).toBe(false);
  });

  it('sets an option of kind serviceGroups, the groups of genara/nestjs, and refuses a bad group name', async () => {
    const plugins = mkdtempSync(join(tmpdir(), 'genara-oss-mcp-plugins-'));
    mkdirSync(join(plugins, 'grouping'));
    const option = { key: 'groups', label: 'App groups', kind: 'serviceGroups', default: [], maxGroups: 20 };
    const manifest = { manifestVersion: 2, id: 'acme/grouping', version: '1.0.0', displayName: 'Grouping', description: 'Groups services.', vendor: 'Acme', category: 'framework', engines: { genara: '^2.0.0', spec: '^12.0.0' }, main: 'src/apply.ts', ownedPaths: [], dependencies: {}, extends: {}, compatibleWith: {}, conflictsWith: [], target: 'project', contributes: { options: [option] }, migratesFrom: [] };
    writeFileSync(join(plugins, 'grouping', 'plugin.json'), JSON.stringify(manifest));
    const { handleApiRequest } = await import('../server/api/router');
    await handleApiRequest({ method: 'POST', segments: ['plugin', 'local'], query: new URLSearchParams(), body: { path: plugins } });
    const project = parseJsonOrToon((await callTool('create_project', { name: 'Mcp Groups' })).text) as { slug: string };
    const made = parseJsonOrToon((await callTool('create_service', { projectId: project.slug, services: [{ name: 'books' }, { name: 'loans' }] })).text) as { results: { id: string }[] };
    const ids = made.results.map((row) => row.id);
    const set = await callTool('update_plugin', { projectId: project.slug, pluginId: 'acme/grouping', enabled: true, config: { options: { groups: [{ name: 'app', serviceIds: ids }] } } });
    expect(set.isError).toBe(false);
    expect(parseJsonOrToon(set.text)).toMatchObject({ config: { options: { groups: [{ name: 'app', serviceIds: ids }] } } });
    const bad = await callTool('update_plugin', { projectId: project.slug, pluginId: 'acme/grouping', config: { options: { groups: [{ name: 'App Group', serviceIds: ids }] } } });
    expect(bad.isError).toBe(true);
  });

  it('sets an option of kind groups over databases, the groups of genara/sqlite', async () => {
    const plugins = mkdtempSync(join(tmpdir(), 'genara-oss-mcp-plugins-'));
    mkdirSync(join(plugins, 'files'));
    const option = { key: 'groups', label: 'Files', kind: 'groups', of: 'databases', default: [], maxGroups: 20 };
    const manifest = { manifestVersion: 2, id: 'acme/files', version: '1.0.0', displayName: 'Files', description: 'Groups databases.', vendor: 'Acme', category: 'framework', engines: { genara: '^2.0.0', spec: '^12.0.0' }, main: 'src/apply.ts', ownedPaths: [], dependencies: {}, extends: {}, compatibleWith: {}, conflictsWith: [], target: 'project', contributes: { options: [option] }, migratesFrom: [] };
    writeFileSync(join(plugins, 'files', 'plugin.json'), JSON.stringify(manifest));
    const { handleApiRequest } = await import('../server/api/router');
    await handleApiRequest({ method: 'POST', segments: ['plugin', 'local'], query: new URLSearchParams(), body: { path: plugins } });
    const groups = [{ name: 'main', databaseIds: ['db-1', 'db-2'] }];
    const project = parseJsonOrToon((await callTool('create_project', { name: 'Mcp Database Groups' })).text) as { slug: string };
    const set = await callTool('update_plugin', { projectId: project.slug, pluginId: 'acme/files', enabled: true, config: { options: { groups } } });
    expect(set.text).not.toContain('rejected');
    expect(parseJsonOrToon(set.text)).toMatchObject({ config: { options: { groups } } });
  });

  it('reads the history of a project through the history routes', async () => {
    const project = parseJsonOrToon((await callTool('create_project', { name: 'Mcp History' })).text) as { slug: string; id: string };
    await callTool('create_service', { projectId: project.slug, services: [{ name: 'billing' }] });
    const feed = await callTool('list_history', { projectId: project.id });
    expect(feed.isError).toBe(false);
    expect(feed.text).toContain('billing');
  });
});

describe('mcp with the SDK client', () => {
  it('connects, lists the tools and calls one, the way an assistant or Claude Code does', async () => {
    const client = new Client({ name: 'test-client', version: '1' });
    const transport = new StreamableHTTPClientTransport(new URL('http://127.0.0.1:3000/api/mcp'), {
      fetch: ((input, init) => {
        const request = new Request(input, init);
        request.headers.set('host', '127.0.0.1:3000');
        return handleMcpRequest(request);
      }) as typeof fetch,
    });
    await client.connect(transport);
    const { tools } = await client.listTools();
    expect(tools.some((tool) => tool.name === 'create_service')).toBe(true);
    const projects = await client.callTool({ name: 'list_projects', arguments: {} });
    expect(projects.isError).toBeFalsy();
    await client.close();
  });
});

describe('mcp origin guard', () => {
  it('refuses a foreign Origin and a foreign Host', async () => {
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    expect((await post(body, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(body, { host: 'evil.example' })).status).toBe(403);
  });

  it('allows a loopback Origin and no Origin at all', async () => {
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
    expect((await post(body, { origin: 'http://localhost:3000' })).status).toBe(200);
    expect((await post(body)).status).toBe(200);
  });
});

describe('mcp backend', () => {
  it('splits a project path with a query into router segments', () => {
    const { segments, query } = parseRoute('project', '/abc/services?x=1');
    expect(segments).toEqual(['project', 'abc', 'services']);
    expect(query.get('x')).toBe('1');
    expect(parseRoute('project', '/?page=1').segments).toEqual(['project']);
  });
});
