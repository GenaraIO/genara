import {
  MCP_SERVER_NOT_FOUND,
  createMcpServer,
  createMcpServerSchema,
  deleteMcpServer,
  findMcpServer,
  headerNameSchema,
  headerValueSchema,
  listMcpServers,
  updateMcpServer,
  updateMcpServerSchema,
} from '../../../lib/mcp-servers';
import { created, notFound, ok, refused, type ApiRequest, type ApiResponse } from './respond';
import { validateBody } from './support';

// /<id>/headers/<name>: sets or removes one header; the value goes in, never out.
async function handleHeader(request: ApiRequest, id: string, rawName: string): Promise<ApiResponse | null> {
  const name = headerNameSchema.safeParse(rawName);
  if (!name.success) return refused('name', name.error.issues[0]?.message ?? 'ERR_MCP_HEADER_NAME_INVALID');
  if (request.method === 'PUT') {
    const parsed = validateBody(headerValueSchema, request.body);
    if ('response' in parsed) return parsed.response;
    const saved = await updateMcpServer(id, { setHeaders: [{ name: name.data, value: parsed.value.value }] });
    return saved ? ok(saved) : notFound(MCP_SERVER_NOT_FOUND);
  }
  if (request.method === 'DELETE') {
    const saved = await updateMcpServer(id, { removeHeaders: [name.data] });
    return saved ? ok(saved) : notFound(MCP_SERVER_NOT_FOUND);
  }
  return null;
}

/** The MCP servers of the assistant; responses carry header names only. The MCP calls themselves are the proxy route. */
export async function handleMcpServerRoutes(request: ApiRequest): Promise<ApiResponse | null> {
  const [id, area, headerName, ...rest] = request.segments;
  if (rest.length > 0) return null;
  if (!id) {
    if (request.method === 'GET') return ok(await listMcpServers());
    if (request.method !== 'POST') return null;
    const parsed = validateBody(createMcpServerSchema, request.body);
    if ('response' in parsed) return parsed.response;
    return created(await createMcpServer(parsed.value));
  }
  if (area === 'headers' && headerName) return handleHeader(request, id, headerName);
  if (area !== undefined) return null;
  if (request.method === 'GET') {
    const server = await findMcpServer(id);
    return server ? ok(server) : notFound(MCP_SERVER_NOT_FOUND);
  }
  if (request.method === 'PATCH') {
    const parsed = validateBody(updateMcpServerSchema, request.body);
    if ('response' in parsed) return parsed.response;
    const saved = await updateMcpServer(id, parsed.value);
    return saved ? ok(saved) : notFound(MCP_SERVER_NOT_FOUND);
  }
  if (request.method === 'DELETE') return (await deleteMcpServer(id)) ? ok() : notFound(MCP_SERVER_NOT_FOUND);
  return null;
}
