import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { InMemoryTransport, type McpServer } from '@modelcontextprotocol/server';
import { findServerForCommand } from '../../src/cli-service/render-project';
import { startTemporaryServer } from './server-process';

export type ToolLink = { client: Client; close: () => Promise<void> };

export type LinkOptions = {
  /** A studio that already runs; default GENARA_STUDIO_URL. */
  studioUrl?: string;
  /** The built web app to start for this call; null runs the tools in this process. Default: what findServerForCommand says. */
  server?: string | null;
};

/** The MCP server of this installation in this process, with its database ready; loaded lazily, it carries the SQLite driver. */
export async function createInProcessServer(): Promise<McpServer> {
  const [{ createServer }, { createLocalBackend }, { DATABASES, prepareData }] = await Promise.all([import('../mcp/server'), import('../mcp/backend'), import('../../src/server/data')]);
  await prepareData(DATABASES);
  return createServer(createLocalBackend());
}

const connectHttp = async (client: Client, base: string): Promise<void> => client.connect(new StreamableHTTPClientTransport(new URL('/api/mcp', base)));

/**
 * A client on the tools: a running studio (GENARA_STUDIO_URL), else the shipped web app started
 * for this call, else the server in this process (a checkout under bun).
 */
export async function openToolLink(options: LinkOptions = {}): Promise<ToolLink> {
  const client = new Client({ name: 'genara-cli', version: '1.0.0' });
  const studioUrl = options.studioUrl ?? process.env.GENARA_STUDIO_URL?.trim();
  if (studioUrl) {
    await connectHttp(client, studioUrl);
    return { client, close: () => client.close() };
  }
  const server = options.server === undefined ? findServerForCommand() : options.server;
  if (server) {
    const running = await startTemporaryServer(server);
    try {
      await connectHttp(client, running.url);
    } catch (error) {
      running.stop();
      throw error;
    }
    return {
      client,
      close: async () => {
        await client.close();
        running.stop();
      },
    };
  }
  const mcpServer = await createInProcessServer();
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await mcpServer.connect(serverSide);
  await client.connect(clientSide);
  return {
    client,
    close: async () => {
      await client.close();
      await mcpServer.close();
    },
  };
}
