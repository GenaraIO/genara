import { handleApiRequest } from '../../src/server/api/router';

export const call = (method: string, path: string, body: Record<string, unknown> = {}, query = '') =>
  handleApiRequest({ method, segments: path.split('/').filter(Boolean), query: new URLSearchParams(query), body });

export async function createTestProject(name: string): Promise<{ id: string; slug: string }> {
  return (await call('POST', 'project', { name })).body as { id: string; slug: string };
}

export const bodyOf = <T>(response: { body?: unknown }): T => response.body as T;
