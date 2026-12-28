import { handleApiRequest } from '../../src/server/api/router';

export const call = (method: string, path: string, body: Record<string, unknown> = {}, query = '') =>
  handleApiRequest({ method, segments: path.split('/').filter(Boolean), query: new URLSearchParams(query), body });

export async function createTestProject(name: string): Promise<{ id: string; slug: string }> {
  const { id } = (await call('POST', 'project', { name })).body as { id: string };
  return { id, slug: await readSlug(id) };
}

/** The slug of a project: only project-local knows it. */
export const readSlug = async (id: string): Promise<string> => ((await call('GET', `project-local/by-slug/${id}`)).body as { slug: string }).slug;

export const bodyOf = <T>(response: { body?: unknown }): T => response.body as T;
