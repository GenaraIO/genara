import { createMcpHandler, type McpHttpHandler } from '@modelcontextprotocol/server';
import { checkLocalRequest } from '../local-guard';
import { createLocalBackend } from './backend';
import { createServer } from './server';

let cached: McpHttpHandler | undefined;

const getHandler = (): McpHttpHandler => {
  cached ??= createMcpHandler(() => createServer(createLocalBackend()));
  return cached;
};

/** One MCP request: stateless streamable HTTP, answered by the tools over the router of this process. */
export async function handleMcpRequest(request: Request): Promise<Response> {
  return checkLocalRequest(request) ?? getHandler().fetch(request);
}
