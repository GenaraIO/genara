import { getApp } from '../../../../server/app';
import { renderLocalProject } from '../../../../cli-service/render-project';
import { buildErrorPayload, classifyError } from '../../../../../lib/cli/errors';
import { checkLocalRequest } from '../../../../../lib/local-guard';

export const dynamic = 'force-dynamic';

// Only the command line that started this process knows the token; a web page cannot call this route.
export async function POST(request: Request) {
  const refused = checkLocalRequest(request);
  if (refused) return refused;
  const token = process.env.GENARA_CLI_TOKEN;
  if (!token || request.headers.get('x-genara-cli-token') !== token) return Response.json({ error: { code: 'usage', message: 'not allowed', hint: null } }, { status: 403 });
  try {
    const body = (await request.json()) as { project: string; options?: Record<string, unknown> };
    await getApp();
    return Response.json(await renderLocalProject(body.project, body.options ?? {}));
  } catch (error) {
    const failure = classifyError(error);
    return Response.json(buildErrorPayload(failure), { status: failure.code === 'not_found' ? 404 : 500 });
  }
}
