// A project of the platform belongs to a namespace, a person's or an organization's, and its answers name it by id:
// namespaceId, and userId, the same id again under its old name (project-service dropped the column, the answer kept the
// key). People read the name instead: owner raphael_schuetz.

type Row = Record<string, unknown>;

const isRecord = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The entries of an answer: the answer itself, or the rows of a list or a page. */
const entriesOf = (value: unknown): Row[] => {
  const rows = Array.isArray(value) ? value : isRecord(value) && Array.isArray(value.data) ? value.data : [value];
  return rows.filter(isRecord);
};

/** The name of the owner an entry carries itself: the first word of its address. */
const ownNameOf = (entry: Row): string | undefined => (Array.isArray(entry.address) && typeof entry.address[0] === 'string' ? entry.address[0] : undefined);

/** The owner namespaces an answer names by id only, so their names must be looked up. */
export function unnamedOwners(value: unknown): string[] {
  const ids = entriesOf(value).flatMap((entry) => (typeof entry.namespaceId === 'string' && ownNameOf(entry) === undefined ? [entry.namespaceId] : []));
  return [...new Set(ids)];
}

/**
 * The answer as people read it: namespaceId becomes owner with the namespace's name, where its id stood; userId goes
 * when it is that id again. The short form also drops an address that only repeats owner and slug. With details the
 * ids stay and the owner is added. An owner whose name is unknown keeps its id.
 */
export function nameOwners(value: unknown, names: ReadonlyMap<string, string>, details = false): unknown {
  const rename = (entry: Row): Row => {
    const id = entry.namespaceId;
    const name = typeof id === 'string' ? (ownNameOf(entry) ?? names.get(id)) : undefined;
    if (name === undefined) return entry;
    const named: Row = {};
    for (const [key, item] of Object.entries(entry)) {
      if (key === 'namespaceId') {
        named.owner = name;
        if (details) named[key] = item;
      } else if (key === 'userId' && item === id && !details) continue;
      else if (key === 'address' && !details && Array.isArray(item) && item.length === 2 && item[0] === name && item[1] === entry.slug) continue;
      else named[key] = item;
    }
    return named;
  };
  if (Array.isArray(value)) return value.map((item) => (isRecord(item) ? rename(item) : item));
  if (isRecord(value) && Array.isArray(value.data)) return { ...value, data: value.data.map((item) => (isRecord(item) ? rename(item) : item)) };
  return isRecord(value) ? rename(value) : value;
}
