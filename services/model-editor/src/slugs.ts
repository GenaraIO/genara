type Row = Record<string, unknown>;

// The list, one project, and what restore and duplicate answer: /project-service, /project-service/<key>, /project-service/<key>/restore; no other area of a project.
const PROJECT_ANSWER = /^\/project-service(\/[^/]+(\/(restore|duplicate))?)?$/;

export const answersProjects = (path: string): boolean => PROJECT_ANSWER.test(path);

/** The answer with the slug right after the name of each project: project-service does not know it, a person types it. */
export function joinSlugs(answer: unknown, slugs: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(answer)) return answer.map((entry) => joinSlugs(entry, slugs));
  if (typeof answer !== 'object' || answer === null) return answer;
  const row = answer as Row;
  if (Array.isArray(row.data)) return { ...row, data: joinSlugs(row.data, slugs) };
  const slug = typeof row.id === 'string' && row.slug === undefined ? slugs.get(row.id) : undefined;
  if (slug === undefined) return row;
  return Object.fromEntries(Object.entries(row).flatMap(([key, value]) => (key === 'name' ? [[key, value], ['slug', slug]] : [[key, value]])));
}

/** The answer of GET /project-local/slugs by project id. */
export const readSlugs = (answer: unknown): Map<string, string> => new Map((answer as { projectId: string; slug: string }[]).map((row) => [row.projectId, row.slug]));
