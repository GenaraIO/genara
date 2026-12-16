import { fromJsonSchema, McpServer, type JsonSchemaType, type Transport } from '@modelcontextprotocol/server';
import { createInProcessServer, openToolLink, type LinkOptions, type ToolLink } from '../tool-link';

export type McpCommandOptions = LinkOptions & { link?: ToolLink; transport?: () => Promise<Transport> };

const openStdio = async (): Promise<Transport> => {
  const { StdioServerTransport } = await import('@modelcontextprotocol/server/stdio');
  return new StdioServerTransport();
};

// Resolves when the other side ends the conversation; stdout is the protocol, so nothing else is written there.
const untilClosed = (protocol: { onclose?: () => void }): Promise<void> => new Promise((resolve) => (protocol.onclose = resolve));

/** A server that lists the tools of the link under their own schemas and hands every call through. */
export async function createBridge(link: ToolLink): Promise<McpServer> {
  const instructions = link.client.getInstructions();
  const bridge = new McpServer({ name: 'genara', version: '1.0.0' }, instructions ? { instructions } : {});
  for (const tool of (await link.client.listTools()).tools) {
    bridge.registerTool(
      tool.name,
      {
        ...(tool.title ? { title: tool.title } : {}),
        ...(tool.description ? { description: tool.description } : {}),
        ...(tool.annotations ? { annotations: tool.annotations } : {}),
        inputSchema: fromJsonSchema<Record<string, unknown>>(tool.inputSchema as JsonSchemaType),
      },
      (args) => link.client.callTool({ name: tool.name, arguments: args }),
    );
  }
  return bridge;
}

/** `genara mcp`: the tools on stdio. In this process from a checkout, else a bridge to the studio's /api/mcp. */
export async function mcpCommand(options: McpCommandOptions = {}): Promise<void> {
  const transport = options.transport ?? openStdio;
  const studioUrl = options.studioUrl ?? process.env.GENARA_STUDIO_URL?.trim();
  const server = options.server === undefined ? (await import('../../../src/cli-service/render-project')).findServerForCommand() : options.server;
  if (!options.link && !studioUrl && !server) {
    const own = await createInProcessServer();
    await own.connect(await transport());
    await untilClosed(own.server);
    return;
  }
  const link = options.link ?? (await openToolLink({ ...(studioUrl ? { studioUrl } : {}), server }));
  try {
    const bridge = await createBridge(link);
    await bridge.connect(await transport());
    await untilClosed(bridge.server);
  } finally {
    if (!options.link) await link.close();
  }
}
