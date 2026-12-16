import { buildPublicConnection, mergeModelConnection, modelConnectionSchema, readModelConnection, removeModelConnection, writeModelConnection } from '../../../lib/model';
import { ok, type ApiRequest, type ApiResponse } from './respond';
import { validateBody } from './support';

/** The saved model connection: read without the key, replaced as a whole, removed. The model calls themselves are the proxy route. */
export async function handleModelRoutes(request: ApiRequest): Promise<ApiResponse | null> {
  const [area, ...rest] = request.segments;
  if (area !== 'connection' || rest.length > 0) return null;
  if (request.method === 'GET') return ok(buildPublicConnection(readModelConnection()));
  if (request.method === 'DELETE') {
    removeModelConnection();
    return ok();
  }
  if (request.method !== 'PUT') return null;
  const parsed = validateBody(modelConnectionSchema, request.body);
  if ('response' in parsed) return parsed.response;
  const saved = mergeModelConnection(parsed.value, readModelConnection());
  writeModelConnection(saved);
  return ok(buildPublicConnection(saved));
}
