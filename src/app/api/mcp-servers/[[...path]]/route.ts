import { checkLocalRequest } from '../../../../../lib/local-guard';
import { getApp } from '../../../../server/app';
import { handleApiRequest } from '../../../../server/api/router';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ path?: string[] }> };

// Its own route, not the generic one: the guard needs the headers, and no page of another site may store a header that the proxy then sends.
async function respond(request: Request, { params }: Context): Promise<Response> {
  const refused = checkLocalRequest(request);
  if (refused) return refused;
  const { path } = await params;
  const body = request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH' ? await request.json().catch(() => ({})) : {};
  // The Nest app first, so the data folder and the migrations are ready.
  await getApp();
  const result = await handleApiRequest({ method: request.method, segments: ['mcp-servers', ...(path ?? [])], query: new URL(request.url).searchParams, body: body as Record<string, unknown> });
  const headers = { 'cache-control': 'no-store' };
  return result.body === undefined ? new Response(null, { status: result.status, headers }) : Response.json(result.body, { status: result.status, headers });
}

export const GET = respond;
export const POST = respond;
export const PUT = respond;
export const PATCH = respond;
export const DELETE = respond;
