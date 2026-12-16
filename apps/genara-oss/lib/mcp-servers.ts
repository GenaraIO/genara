import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getDb } from './db';

export const MCP_SERVER_NOT_FOUND = 'ERR_MCP_SERVER_NOT_FOUND';

// An HTTP header name (RFC 9110 token): letters, digits and !#$%&'*+.^_`|~-, 1-100 chars; no space, colon or empty name.
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,100}$/;

// The proxy sets these itself or they describe the connection, so a stored value would break the call.
const RESERVED_HEADERS = new Set([
  'accept',
  'connection',
  'content-length',
  'content-type',
  'host',
  'keep-alive',
  'last-event-id',
  'mcp-protocol-version',
  'mcp-session-id',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const headerName = z
  .string({ error: 'ERR_MCP_HEADER_NAME_INVALID' })
  .trim()
  .regex(HEADER_NAME, 'ERR_MCP_HEADER_NAME_INVALID')
  .transform((value) => value.toLowerCase())
  .refine((value) => !RESERVED_HEADERS.has(value), 'ERR_MCP_HEADER_NAME_RESERVED');

const headerValue = z
  .string({ error: 'ERR_MCP_HEADER_VALUE_INVALID' })
  .trim()
  .min(1, 'ERR_MCP_HEADER_VALUE_INVALID')
  .max(8000, 'ERR_MCP_HEADER_VALUE_INVALID')
  // Matches CR, LF or NUL anywhere: such a value could smuggle a second header, so it is refused.
  .refine((value) => !/[\r\n\0]/.test(value), 'ERR_MCP_HEADER_VALUE_INVALID');

const headerSchema = z.object({ name: headerName, value: headerValue }).strict();
const headerList = z.array(headerSchema).max(50, 'ERR_MCP_HEADERS_TOO_MANY');

const serverName = z.string({ error: 'ERR_MCP_SERVER_NAME_INVALID' }).trim().min(1, 'ERR_MCP_SERVER_NAME_INVALID').max(200, 'ERR_MCP_SERVER_NAME_INVALID');
const serverUrl = z
  // Only http and https; ftp, file, javascript and the like are refused.
  .url({ protocol: /^https?$/, error: 'ERR_MCP_SERVER_URL_INVALID' })
  .max(2000, 'ERR_MCP_SERVER_URL_INVALID');

export const createMcpServerSchema = z
  .object({ name: serverName, url: serverUrl, enabled: z.boolean().default(true), headers: headerList.default([]) })
  .strict();

// headers replaces the whole set; setHeaders and removeHeaders change single names.
export const updateMcpServerSchema = z
  .object({
    name: serverName.optional(),
    url: serverUrl.optional(),
    enabled: z.boolean().optional(),
    headers: headerList.optional(),
    setHeaders: headerList.optional(),
    removeHeaders: z.array(headerName).max(50).optional(),
  })
  .strict();

export const headerValueSchema = z.object({ value: headerValue }).strict();
export const headerNameSchema = headerName;

export type McpServerHeaderInput = z.output<typeof headerSchema>;

/** What leaves the server: the header names, never a value. */
export type PublicMcpServer = { id: string; name: string; url: string; enabled: boolean; headerNames: string[]; createdAt: string; updatedAt: string };

type ServerRow = { id: string; name: string; url: string; enabled: boolean; created_at: Date; updated_at: Date; mcp_server_header: { name: string }[] };

export const buildPublicServer = (row: ServerRow): PublicMcpServer => ({
  id: row.id,
  name: row.name,
  url: row.url,
  enabled: row.enabled,
  headerNames: row.mcp_server_header.map((header) => header.name).sort(),
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

const withHeaderNames = { mcp_server_header: { select: { name: true } } } as const;

// The last value of a name wins, so a list that repeats a name never fails on the primary key.
const dedupeHeaders = (headers: McpServerHeaderInput[]): McpServerHeaderInput[] => [...new Map(headers.map((header) => [header.name, header])).values()];

export async function listMcpServers(): Promise<PublicMcpServer[]> {
  const rows = await getDb().mcpServer.findMany({ include: withHeaderNames, orderBy: [{ created_at: 'asc' }, { name: 'asc' }] });
  return rows.map(buildPublicServer);
}

export async function findMcpServer(id: string): Promise<PublicMcpServer | null> {
  const row = await getDb().mcpServer.findUnique({ where: { id }, include: withHeaderNames });
  return row ? buildPublicServer(row) : null;
}

export async function createMcpServer(input: z.output<typeof createMcpServerSchema>, now = new Date()): Promise<PublicMcpServer> {
  const row = await getDb().mcpServer.create({
    data: {
      id: randomUUID(),
      name: input.name,
      url: input.url,
      enabled: input.enabled,
      created_at: now,
      updated_at: now,
      mcp_server_header: { create: dedupeHeaders(input.headers) },
    },
    include: withHeaderNames,
  });
  return buildPublicServer(row);
}

export async function updateMcpServer(id: string, input: z.output<typeof updateMcpServerSchema>, now = new Date()): Promise<PublicMcpServer | null> {
  const db = getDb();
  return db.$transaction(async (tx) => {
    if (!(await tx.mcpServer.findUnique({ where: { id }, select: { id: true } }))) return null;
    if (input.headers) {
      await tx.mcpServerHeader.deleteMany({ where: { server_id: id } });
      await tx.mcpServerHeader.createMany({ data: dedupeHeaders(input.headers).map((header) => ({ ...header, server_id: id })) });
    }
    for (const header of dedupeHeaders(input.setHeaders ?? [])) {
      await tx.mcpServerHeader.upsert({
        where: { server_id_name: { server_id: id, name: header.name } },
        create: { server_id: id, name: header.name, value: header.value },
        update: { value: header.value },
      });
    }
    if (input.removeHeaders?.length) await tx.mcpServerHeader.deleteMany({ where: { server_id: id, name: { in: input.removeHeaders } } });
    const row = await tx.mcpServer.update({
      where: { id },
      data: { name: input.name, url: input.url, enabled: input.enabled, updated_at: now },
      include: withHeaderNames,
    });
    return buildPublicServer(row);
  });
}

export async function deleteMcpServer(id: string): Promise<boolean> {
  const { count } = await getDb().mcpServer.deleteMany({ where: { id } });
  return count > 0;
}

const jsonError = (status: number, code: string): Response => Response.json({ statusCode: status, code }, { status });

// The MCP Streamable HTTP calls: POST sends messages, GET opens the server stream, DELETE ends the session.
const FORWARDED_METHODS = new Set(['GET', 'POST', 'DELETE']);

// Only these browser headers pass; everything else, Authorization and Cookie included, stays behind.
const PASSED_REQUEST_HEADERS = ['accept', 'content-type', 'last-event-id', 'mcp-protocol-version', 'mcp-session-id'];
const PASSED_RESPONSE_HEADERS = ['content-type', 'mcp-session-id', 'mcp-protocol-version'];

type SendRequest = (url: string, init: RequestInit) => Promise<Response>;

/** Forwards one MCP call to the stored address with the stored headers and streams the answer back unbuffered. */
export async function forwardMcpRequest(request: Request, id: string, send: SendRequest = fetch): Promise<Response> {
  if (!FORWARDED_METHODS.has(request.method)) return jsonError(405, 'ERR_METHOD_NOT_ALLOWED');
  const server = await getDb().mcpServer.findUnique({ where: { id }, include: { mcp_server_header: true } });
  if (!server) return jsonError(404, MCP_SERVER_NOT_FOUND);
  if (!server.enabled) return jsonError(409, 'ERR_MCP_SERVER_DISABLED');

  const headers = new Headers();
  for (const name of PASSED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  // Stored headers go last, so nothing from the browser can replace them.
  for (const header of server.mcp_server_header) headers.set(header.name, header.value);
  const body = request.method === 'POST' ? await request.arrayBuffer() : undefined;

  let upstream: Response;
  try {
    // A redirect would carry the stored headers to another host, so it fails instead of being followed.
    upstream = await send(server.url, { method: request.method, headers, body, redirect: 'error', signal: request.signal });
  } catch {
    return jsonError(502, 'ERR_MCP_SERVER_UNREACHABLE');
  }
  const answer = new Headers({ 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  for (const name of PASSED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) answer.set(name, value);
  }
  const empty = upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
  return new Response(empty ? null : upstream.body, { status: upstream.status, headers: answer });
}
