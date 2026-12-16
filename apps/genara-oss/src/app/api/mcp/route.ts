import { getService } from '../../../server/app';
import { handleMcpRequest } from '../../../../lib/mcp/handler';
import type { UiServiceService } from '../../../ui-service/ui-service.service';

export const dynamic = 'force-dynamic';

async function respond(request: Request): Promise<Response> {
  // Touch the Nest app first so the data folder and the migrations are ready.
  await getService<UiServiceService>('UiServiceService');
  return handleMcpRequest(request);
}

export const GET = respond;
export const POST = respond;
export const DELETE = respond;
