import type { ProjectSpecification } from '@genara-io/model';

type Named = { id: string; name: string };

const listNamed = (record: Record<string, { name: string }> | undefined): Named[] =>
  Object.entries(record ?? {}).map(([id, { name }]) => ({ id, name }));

/** Adds old id → new id for every name that lost its id on one side and has exactly one successor on the other. */
function pairByName(before: Named[], now: Named[], renewed: Map<string, string>): void {
  const beforeIds = new Set(before.map(({ id }) => id));
  const nowIds = new Set(now.map(({ id }) => id));
  const gone = before.filter(({ id }) => !nowIds.has(id));
  const fresh = now.filter(({ id }) => !beforeIds.has(id));
  for (const { id, name } of gone) {
    const successors = fresh.filter((each) => each.name === name);
    const isOnlyOne = gone.filter((each) => each.name === name).length === 1 && successors.length === 1;
    if (isOnlyOne) renewed.set(id, successors[0]!.id);
  }
}

function replaceIds(value: unknown, renewed: ReadonlyMap<string, string>): unknown {
  if (typeof value === 'string') return renewed.get(value) ?? value;
  if (Array.isArray(value)) return value.map((each) => replaceIds(each, renewed));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [renewed.get(key) ?? key, replaceIds(each, renewed)]));
}

/**
 * `before` with the ids of `now` for every database, enum, table and column that only got a new id: same place, same name.
 * Copying or importing a model renews ids, and a migration matches by id: without this it would drop the table with its rows
 * and create an empty one. An id both sides know always wins, so a rename stays a rename.
 */
export function matchIds(before: ProjectSpecification, now: ProjectSpecification): ProjectSpecification {
  const renewed = new Map<string, string>();
  pairByName(listNamed(before.databases), listNamed(now.databases), renewed);
  pairByName(listNamed(before.enums), listNamed(now.enums), renewed);

  const placeTable = ([id, table]: [string, { name: string; databaseId?: string }]): Named => {
    const databaseId = table.databaseId ?? '';
    return { id, name: `${renewed.get(databaseId) ?? databaseId}/${table.name}` };
  };
  pairByName(Object.entries(before.tables ?? {}).map(placeTable), Object.entries(now.tables ?? {}).map(placeTable), renewed);

  for (const [id, table] of Object.entries(before.tables ?? {})) {
    const successor = now.tables?.[renewed.get(id) ?? id];
    if (successor) pairByName(table.columns, successor.columns, renewed);
  }
  return renewed.size === 0 ? before : (replaceIds(before, renewed) as ProjectSpecification);
}
