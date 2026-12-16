import { getService } from '../../../../../../../server/app';
import type { ProjectServiceService } from '../../../../../../../project-service/project-service.service';

export const dynamic = 'force-dynamic';

// An empty or invalid body is the same as no body.
async function readBody(request: Request): Promise<unknown> {
  return request.json().catch(() => ({}));
}

// A Nest exception carries its status; anything else is a 500.
async function handle(run: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json((await run()) ?? null);
  } catch (error) {
    const status = typeof (error as { getStatus?: () => number }).getStatus === 'function' ? (error as { getStatus: () => number }).getStatus() : 500;
    return Response.json({ message: error instanceof Error ? error.message : String(error) }, { status });
  }
}

export async function PATCH(request: Request, context: { params: Promise<Record<string, string>> }) {
  return handle(async () => (await getService<ProjectServiceService>('ProjectServiceService')).updatePlugin(await context.params as never, await readBody(request) as never));
}
