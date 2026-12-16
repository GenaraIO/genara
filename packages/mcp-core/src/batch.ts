import { describeFailure, GenaraApiError } from './errors';

/** One element of a list create: its id on success, the reason on failure, plus what a follow-up call needs. */
export type Outcome = { name: string; id?: string; error?: string } & Record<string, unknown>;

export type ListAnswer = { created: number; failed: number; results: Outcome[] };

const readError = (error: unknown): string => {
  if (error instanceof GenaraApiError) return error.message;
  return describeFailure(error) ?? (error instanceof Error ? error.message : String(error));
};

/** Creates the elements one after another in input order; a failing element is recorded and the rest go on. */
export async function createEach<T>(
  items: readonly T[],
  label: (item: T) => string,
  run: (item: T) => Promise<{ id: string } & Record<string, unknown>>,
): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  for (const item of items) {
    try {
      const { id, ...extra } = await run(item);
      outcomes.push({ name: label(item), id, ...extra });
    } catch (error) {
      outcomes.push({ name: label(item), error: readError(error) });
    }
  }
  return outcomes;
}

/** The answer of a list create: counts first, then every element in input order. */
export const buildListAnswer = (outcomes: Outcome[]): ListAnswer => {
  const failed = outcomes.filter((row) => row.error !== undefined).length;
  return { created: outcomes.length - failed, failed, results: outcomes };
};

export type Named = { id: string; name: string };

/** An id stays; the name of exactly one entry becomes its id; a name several entries share is refused; anything else stays as given. */
export function pickNamedId(entries: readonly Named[], ref: string): string {
  if (entries.some((entry) => entry.id === ref)) return ref;
  const named = entries.filter((entry) => entry.name === ref);
  if (named.length > 1) throw new GenaraApiError(400, `"${ref}" names ${named.length} elements; give the id instead`);
  return named[0]?.id ?? ref;
}

/** Turns a reference into an id: an id stays, the name of exactly one element becomes its id. */
export type NameIndex = {
  resolve: (ref: string) => Promise<string>;
  resolveAll: (refs: readonly string[]) => Promise<string[]>;
  add: (entry: Named) => void;
};

/**
 * Names of one kind, read once and only when a reference needs them. Elements created in the same call join through add.
 * A list the caller may not read resolves nothing, so ids still work; a reference that matches nothing stays as given and the service reports it.
 */
export function buildNameIndex(load: () => Promise<Named[]>): NameIndex {
  const added: Named[] = [];
  let loaded: Promise<Named[]> | undefined;
  // A list read after an element of this call was created already holds it; it counts once.
  const readEntries = async () => {
    const stored = await (loaded ??= load().catch(() => []));
    return [...stored, ...added.filter((entry) => !stored.some((row) => row.id === entry.id))];
  };
  const resolve = async (ref: string) => pickNamedId(await readEntries(), ref);
  return {
    resolve,
    resolveAll: (refs) => Promise.all(refs.map(resolve)),
    add: (entry) => {
      added.push(entry);
    },
  };
}
