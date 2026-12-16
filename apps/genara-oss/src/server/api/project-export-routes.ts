import { readRuns } from '../../../lib/spec/runs';
import { readRenderPlan, runInstantExport, startExport } from './generator-routes';
import { notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import type { ProjectRow } from './support';

/** The area project/<key>/export: start a render run, the render plan, the runs of the project. */
export async function handleProjectExport(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  const [first, second] = request.segments;
  if (request.method === 'POST' && first === undefined) return startExport(project);
  if (request.method === 'POST' && first === 'instant') return runInstantExport(project);
  if (request.method === 'GET' && first === 'plan') return readRenderPlan(project);
  if (request.method === 'GET' && first === 'runs') {
    const runs = readRuns().filter((run) => run.projectId === project.id);
    if (second === undefined) return ok(runs);
    return runs.find((run) => run.id === second) ? ok(runs.find((run) => run.id === second)) : notFound('ERR_EXPORT_NOT_FOUND');
  }
  return null;
}
