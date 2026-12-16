"use client";

import axios from "axios";
import { create } from "zustand";
import { legacyHeaders } from "./headers";
import type { HttpHeader } from "./types";

// The key of the former browser store; read once to move its servers into the program, then removed.
export const MCP_CONFIG_STORAGE_KEY = "assistant-mcp-servers";

export const MCP_PROXY_PATH = "/api/mcp-proxy";

export type McpTransport = "http";

// Header values stay in the program: the browser only learns which names are set.
export type McpServerConfig = {
  id: string;
  name: string;
  url: string;
  transport: McpTransport;
  enabled: boolean;
  headerNames?: string[];
};

export type McpServerInput = { name: string; url: string; enabled: boolean; headers?: HttpHeader[] };

type ServerResponse = { id: string; name: string; url: string; enabled: boolean; headerNames: string[] };

type LegacyServer = { name: string; url: string; enabled?: boolean; headers?: HttpHeader[]; headerName?: string; headerValue?: string };

type StoredMcpConfigs = { servers?: LegacyServer[]; byProject?: Record<string, LegacyServer[]> };

const sameServer = (server: LegacyServer) => `${server.url}\n${JSON.stringify(server.headers ?? [])}`;

// Version 1 kept one list per project, version 2 one per browser; both become inputs, exact duplicates collapse.
export const migrateMcpConfigs = (persisted: unknown): McpServerInput[] => {
  const stored = (persisted ?? {}) as StoredMcpConfigs;
  const all = (stored.servers ?? Object.values(stored.byProject ?? {}).flat()).map(({ headerName, headerValue, ...server }) => ({
    ...server,
    headers: server.headers ?? legacyHeaders(headerName, headerValue),
  }));
  const seen = new Set<string>();
  return all
    .filter((server) => {
      const key = sameServer(server);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((server) => ({ name: server.name, url: server.url, enabled: server.enabled !== false, headers: server.headers ?? [] }));
};

const mcpAxios = axios.create({
  baseURL: "/api/mcp-servers",
  headers: { "Content-Type": "application/json" },
  allowAbsoluteUrls: false,
});

const toConfig = (server: ServerResponse): McpServerConfig => ({
  id: server.id,
  name: server.name,
  url: server.url,
  transport: "http",
  enabled: server.enabled,
  headerNames: server.headerNames,
});

export type McpServerApi = {
  list: () => Promise<McpServerConfig[]>;
  create: (input: McpServerInput) => Promise<McpServerConfig>;
  update: (id: string, patch: { name?: string; url?: string; enabled?: boolean }) => Promise<McpServerConfig>;
  remove: (id: string) => Promise<void>;
};

// Same-origin, fixed path: the program stores the servers, not an address from the environment.
export const mcpServerApi: McpServerApi = {
  list: async () => (await mcpAxios.get<ServerResponse[]>("")).data.map(toConfig),
  create: async (input) => toConfig((await mcpAxios.post<ServerResponse>("", input)).data),
  update: async (id, patch) => toConfig((await mcpAxios.patch<ServerResponse>(`/${encodeURIComponent(id)}`, patch)).data),
  remove: async (id) => {
    await mcpAxios.delete(`/${encodeURIComponent(id)}`);
  },
};

type KeyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const readLegacyServers = (storage: KeyStorage): McpServerInput[] => {
  const raw = storage.getItem(MCP_CONFIG_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { state?: unknown };
    return migrateMcpConfigs(parsed?.state ?? parsed);
  } catch {
    return [];
  }
};

/** Moves servers of the former browser store into the program, one by one; what fails stays for the next try. */
export async function migrateLocalMcpServers(storage: KeyStorage, api: Pick<McpServerApi, "create"> = mcpServerApi): Promise<number> {
  const pending = readLegacyServers(storage);
  if (pending.length === 0) {
    storage.removeItem(MCP_CONFIG_STORAGE_KEY);
    return 0;
  }
  let moved = 0;
  while (pending.length > 0) {
    try {
      await api.create(pending[0]!);
    } catch {
      return moved;
    }
    pending.shift();
    moved += 1;
    // Rewritten after each move, so a second tab or a crash never posts the same server twice.
    if (pending.length > 0) storage.setItem(MCP_CONFIG_STORAGE_KEY, JSON.stringify({ state: { servers: pending }, version: 3 }));
  }
  storage.removeItem(MCP_CONFIG_STORAGE_KEY);
  return moved;
}

const browserStorage = (): KeyStorage | undefined => (typeof window === "undefined" ? undefined : window.localStorage);

type McpConfigState = {
  servers: McpServerConfig[];
  loaded: boolean;
  load: () => Promise<McpServerConfig[]>;
  add: (input: McpServerInput) => Promise<McpServerConfig>;
  update: (id: string, patch: { name?: string; url?: string; enabled?: boolean }) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

/** Builds the store on an API, so a test can hand in its own. */
export const createMcpConfigStore = (api: McpServerApi = mcpServerApi, storage: () => KeyStorage | undefined = browserStorage) => {
  let loading: Promise<McpServerConfig[]> | undefined;
  return create<McpConfigState>()((set, get) => ({
    servers: [],
    loaded: false,

    // One load per page; the old browser store moves first, so its servers show up in the same list.
    load: () => {
      if (get().loaded) return Promise.resolve(get().servers);
      loading ??= (async () => {
        const local = storage();
        if (local) await migrateLocalMcpServers(local, api);
        const servers = await api.list();
        set({ servers, loaded: true });
        return servers;
      })().finally(() => {
        loading = undefined;
      });
      return loading;
    },

    add: async (input) => {
      const saved = await api.create(input);
      set((state) => ({ servers: [...state.servers, saved] }));
      return saved;
    },

    update: async (id, patch) => {
      const saved = await api.update(id, patch);
      set((state) => ({ servers: state.servers.map((entry) => (entry.id === id ? saved : entry)) }));
    },

    remove: async (id) => {
      await api.remove(id);
      set((state) => ({ servers: state.servers.filter((entry) => entry.id !== id) }));
    },
  }));
};

// Per machine, not per account: the program stores the servers, the browser only shows them.
export const useMcpConfigs = createMcpConfigStore();

export function loadMcpServers(): Promise<McpServerConfig[]> {
  return useMcpConfigs.getState().load();
}

export function useMcpServers(): McpServerConfig[] {
  return useMcpConfigs((state) => state.servers);
}

// The proxy adds the stored headers; the built-in server keeps its own same-origin address.
export const buildProxyUrl = (id: string): string => `${MCP_PROXY_PATH}/${encodeURIComponent(id)}`;
