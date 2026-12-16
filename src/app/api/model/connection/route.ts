import { checkLocalRequest } from '../../../../../lib/local-guard';
import { handleApiRequest } from '../../../../server/api/router';

export const dynamic = 'force-dynamic';

// Its own route, not the generic one: the guard needs the headers, and a page of another site must never replace the address the key is sent to.
async function respond(request: Request): Promise<Response> {
  const refused = checkLocalRequest(request);
  if (refused) return refused;
  const body = request.method === 'PUT' ? await request.json().catch(() => ({})) : {};
  const result = await handleApiRequest({ method: request.method, segments: ['model', 'connection'], query: new URL(request.url).searchParams, body: body as Record<string, unknown> });
  const headers = { 'cache-control': 'no-store' };
  return result.body === undefined ? new Response(null, { status: result.status, headers }) : Response.json(result.body, { status: result.status, headers });
}

export const GET = respond;
export const PUT = respond;
export const DELETE = respond;
