import { describe, expect, it } from 'bun:test';
import { MCP_CONFIG_STORAGE_KEY, buildProxyUrl, createMcpConfigStore, migrateLocalMcpServers, migrateMcpConfigs, type McpServerApi, type McpServerConfig, type McpServerInput } from './mcpConfig';

const buildStorage = (initial?: unknown) => {
  const items = new Map<string, string>();
  if (initial !== undefined) items.set(MCP_CONFIG_STORAGE_KEY, typeof initial === 'string' ? initial : JSON.stringify(initial));
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key) };
};

const buildApi = (failAfter = Infinity) => {
  const created: McpServerInput[] = [];
  const servers: McpServerConfig[] = [];
  const api: McpServerApi = {
    list: async () => [...servers],
    create: async (input) => {
      if (created.length >= failAfter) throw new Error('down');
      created.push(input);
      const saved: McpServerConfig = { id: `id-${created.length}`, name: input.name, url: input.url, transport: 'http', enabled: input.enabled, headerNames: (input.headers ?? []).map((header) => header.name.toLowerCase()) };
      servers.push(saved);
      return saved;
    },
    update: async (id, patch) => {
      const index = servers.findIndex((server) => server.id === id);
      servers[index] = { ...servers[index]!, ...patch };
      return servers[index]!;
    },
    remove: async (id) => {
      servers.splice(servers.findIndex((server) => server.id === id), 1);
    },
  };
  return { api, created, servers };
};

const legacy = {
  state: {
    servers: [
      { id: 'a', name: 'A', url: 'http://127.0.0.1:9001/mcp', transport: 'http', enabled: true, headers: [{ name: 'Authorization', value: 'Bearer a' }] },
      { id: 'b', name: 'B', url: 'http://127.0.0.1:9002/mcp', transport: 'http', enabled: false, headerName: 'X-Key', headerValue: 'k' },
    ],
  },
  version: 2,
};

describe('mcp config migration', () => {
  it('posts every stored server with its headers, then removes the key', async () => {
    const storage = buildStorage(legacy);
    const { api, created } = buildApi();
    expect(await migrateLocalMcpServers(storage, api)).toBe(2);
    expect(created).toEqual([
      { name: 'A', url: 'http://127.0.0.1:9001/mcp', enabled: true, headers: [{ name: 'Authorization', value: 'Bearer a' }] },
      { name: 'B', url: 'http://127.0.0.1:9002/mcp', enabled: false, headers: [{ name: 'X-Key', value: 'k' }] },
    ]);
    expect(storage.items.has(MCP_CONFIG_STORAGE_KEY)).toBe(false);
  });

  it('keeps what failed for the next try and never posts a moved server twice', async () => {
    const storage = buildStorage(legacy);
    const first = buildApi(1);
    expect(await migrateLocalMcpServers(storage, first.api)).toBe(1);
    const left = JSON.parse(storage.items.get(MCP_CONFIG_STORAGE_KEY)!);
    expect(left.state.servers.map((server: { name: string }) => server.name)).toEqual(['B']);
    const second = buildApi();
    expect(await migrateLocalMcpServers(storage, second.api)).toBe(1);
    expect(second.created.map((server) => server.name)).toEqual(['B']);
    expect(storage.items.has(MCP_CONFIG_STORAGE_KEY)).toBe(false);
  });

  it('reads the per-project version 1 shape and collapses exact duplicates', () => {
    const server = { name: 'A', url: 'http://x/mcp', headers: [{ name: 'X', value: '1' }] };
    expect(migrateMcpConfigs({ byProject: { p1: [server], p2: [server] } })).toEqual([{ name: 'A', url: 'http://x/mcp', enabled: true, headers: [{ name: 'X', value: '1' }] }]);
    expect(migrateMcpConfigs(undefined)).toEqual([]);
  });

  it('drops an empty or unreadable key and posts nothing', async () => {
    for (const initial of ['not json', { state: { servers: [] } }]) {
      const storage = buildStorage(initial);
      const { api, created } = buildApi();
      expect(await migrateLocalMcpServers(storage, api)).toBe(0);
      expect(created).toHaveLength(0);
      expect(storage.items.has(MCP_CONFIG_STORAGE_KEY)).toBe(false);
    }
  });
});

describe('mcp config store', () => {
  it('migrates once on the first load, then lists from the API', async () => {
    const storage = buildStorage(legacy);
    const { api, created } = buildApi();
    const store = createMcpConfigStore(api, () => storage);
    const [first, second] = await Promise.all([store.getState().load(), store.getState().load()]);
    expect(first.map((server) => server.name)).toEqual(['A', 'B']);
    expect(second).toEqual(first);
    expect(await store.getState().load()).toEqual(first);
    expect(created).toHaveLength(2);
    expect(JSON.stringify(store.getState().servers)).not.toContain('Bearer a');
  });

  it('adds, updates and removes through the API', async () => {
    const { api, servers } = buildApi();
    const store = createMcpConfigStore(api, () => undefined);
    await store.getState().load();
    const saved = await store.getState().add({ name: 'C', url: 'http://c/mcp', enabled: true, headers: [{ name: 'Authorization', value: 'secret' }] });
    expect(saved.headerNames).toEqual(['authorization']);
    await store.getState().update(saved.id, { enabled: false });
    expect(store.getState().servers[0]?.enabled).toBe(false);
    await store.getState().remove(saved.id);
    expect(store.getState().servers).toEqual([]);
    expect(servers).toEqual([]);
  });

  it('builds the proxy address from the id', () => {
    expect(buildProxyUrl('a b')).toBe('/api/mcp-proxy/a%20b');
  });
});
