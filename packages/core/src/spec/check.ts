import { ProjectSpecificationSchema } from '@genara-io/model';

export type SpecIssue = { path: string; message: string };

/**
 * What keeps a specification from passing the spec library's schema, each issue with its path. Allow-list keys are
 * `<endpoint>~<actorType>~<actorRef>`, as the platform writes them; the library's id rule has no '~', so the entries
 * are checked under neutral keys and an issue names the real key again.
 */
export function findSpecIssues(spec: unknown): SpecIssue[] {
  const value = (spec ?? {}) as { accessControlAllowList?: Record<string, object> };
  const keys = Object.keys(value.accessControlAllowList ?? {});
  const allowList = Object.fromEntries(keys.map((key, index) => [`entry-${index}`, { ...value.accessControlAllowList![key], id: `entry-${index}` }]));
  const checked = ProjectSpecificationSchema.safeParse(typeof spec === 'object' && spec !== null ? { ...spec, accessControlAllowList: allowList } : spec);
  if (checked.success) return [];
  return checked.error.issues.map((issue) => {
    const path = issue.path.map(String);
    if (path[0] === 'accessControlAllowList' && path[1]?.startsWith('entry-')) path[1] = keys[Number(path[1].slice('entry-'.length))] ?? path[1];
    return { path: path.join('.'), message: issue.message };
  });
}

/** The issues as one line each, the first `max` of them; the rest as a count. */
export function formatSpecIssues(issues: SpecIssue[], max = 10): string[] {
  const lines = issues.slice(0, max).map((issue) => `${issue.path || '(the specification)'}: ${issue.message}`);
  return issues.length > max ? [...lines, `… and ${issues.length - max} more`] : lines;
}
