import { getDb } from '../../db';
import { searchResultsResponseSchema, searchResultTypeSchema, type SearchResult, type SearchResultType } from '../../schemas/search';
import { ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, type ProjectRow } from './support';

const RESULTS_PER_TYPE = 8;
const RECENT_PER_TYPE_IN_ALL = 3;
const RESULTS_IN_ONE_TYPE = 20;
const QUERY_MAX = 200;

type Find = { take: number; orderBy?: { updated_at: 'desc' }; contains?: { contains: string } };

const pickLimit = (query: string, scoped: boolean): number => (scoped ? RESULTS_IN_ONE_TYPE : query ? RESULTS_PER_TYPE : RECENT_PER_TYPE_IN_ALL);

// Names are matched as a substring without regard to case; SQLite compares ASCII letters that way on its own.
async function findType(type: SearchResultType, projectId: string, find: Find): Promise<SearchResult[]> {
  const db = getDb();
  const { take, orderBy, contains } = find;
  const named = contains ? { name: contains } : {};
  switch (type) {
    case 'service':
      return (await db.service.findMany({ where: { project_id: projectId, ...named }, select: { id: true, name: true }, take, orderBy })).map((row) => ({ type, id: row.id, title: row.name }));
    case 'endpoint':
      return (
        await db.endpoint.findMany({
          where: { project_id: projectId, ...(contains ? { OR: [{ name: contains }, { path: contains }] } : {}) },
          select: { id: true, name: true, method: true, path: true, service: { select: { name: true } } },
          take,
          orderBy,
        })
      ).map((row) => ({ type, id: row.id, title: `${row.method} ${row.path}`, subtitle: `${row.name} · ${row.service.name}` }));
    case 'data-type':
      return (await db.dataType.findMany({ where: { project_id: projectId, ...named }, select: { id: true, name: true }, take, orderBy })).map((row) => ({ type, id: row.id, title: row.name }));
    case 'variable':
      return (await db.environmentVariables.findMany({ where: { project_id: projectId, ...(contains ? { key: contains } : {}) }, select: { id: true, key: true }, take, orderBy })).map((row) => ({ type, id: row.id, title: row.key }));
    case 'flow':
      return (await db.flow.findMany({ where: { project_id: projectId, ...named }, select: { id: true, name: true }, take, orderBy })).map((row) => ({ type, id: row.id, title: row.name }));
    case 'event':
      return (await db.event.findMany({ where: { project_id: projectId, ...named }, select: { id: true, name: true }, take, orderBy })).map((row) => ({ type, id: row.id, title: row.name }));
    case 'function':
      return (
        await db.serviceFunction.findMany({ where: { project_id: projectId, ...named }, select: { id: true, name: true, service_id: true, service: { select: { name: true } } }, take, orderBy })
      ).map((row) => ({ type, id: row.id, title: row.name, subtitle: row.service.name, serviceId: row.service_id }));
    case 'actor':
      return (await db.actor.findMany({ where: { project_id: projectId, ...named }, select: { id: true, name: true }, take, orderBy })).map((row) => ({ type, id: row.id, title: row.name }));
    case 'workload':
      return (await db.workload.findMany({ where: { project_id: projectId, ...named }, select: { id: true, name: true }, take, orderBy })).map((row) => ({ type, id: row.id, title: row.name }));
  }
}

/** Answers project/<key>/search?q=&scope=: names across the model; without a query it lists the latest changes of a scope. */
export async function handleSearch(request: ApiRequest, project: ProjectRow): Promise<ApiResponse | null> {
  if (request.method !== 'GET' || request.segments.length > 0) return null;
  const query = (request.query.get('q') ?? '').trim();
  const scopeText = request.query.get('scope');
  const scope = scopeText === null || scopeText === 'all' ? undefined : searchResultTypeSchema.safeParse(scopeText);
  if (query.length > QUERY_MAX || (scope && !scope.success)) return failure(400, 'ERR_VALIDATION');
  // A blank query without a scope stays empty: the quick search relies on that.
  if (!query && scopeText === null) return ok([]);
  const types = scope?.success ? [scope.data] : searchResultTypeSchema.options;
  const find: Find = { take: pickLimit(query, scope !== undefined), ...(query ? { contains: { contains: query } } : { orderBy: { updated_at: 'desc' } }) };
  const hits = (await Promise.all(types.map((type) => findType(type, project.id, find)))).flat();
  return ok(searchResultsResponseSchema.parse(hits));
}
