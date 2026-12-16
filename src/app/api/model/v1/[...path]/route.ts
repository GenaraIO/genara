import { checkLocalRequest } from '../../../../../../lib/local-guard';
import { forwardModelRequest } from '../../../../../../lib/model';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ path: string[] }> };

async function respond(request: Request, { params }: Context): Promise<Response> {
  const refused = checkLocalRequest(request);
  if (refused) return refused;
  const { path } = await params;
  return forwardModelRequest(request, path.join('/'));
}

export const GET = respond;
export const POST = respond;
