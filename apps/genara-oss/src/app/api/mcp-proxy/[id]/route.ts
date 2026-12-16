import { checkLocalRequest } from '../../../../../lib/local-guard';
import { forwardMcpRequest } from '../../../../../lib/mcp-servers';
import { getApp } from '../../../../server/app';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

async function respond(request: Request, { params }: Context): Promise<Response> {
  const refused = checkLocalRequest(request);
  if (refused) return refused;
  const { id } = await params;
  await getApp();
  return forwardMcpRequest(request, id);
}

export const GET = respond;
export const POST = respond;
export const DELETE = respond;
