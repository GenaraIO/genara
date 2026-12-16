
// A PATCH that answers 200 but kept an old value; apiErrorMessage turns it into a catalog text.
export class SaveNotAppliedError extends Error {
  readonly code = "ERR_CLIENT_SAVE_NOT_APPLIED";
  readonly source: string;
  readonly fields: string[];

  constructor(source: string, fields: string[]) {
    super(`${source} did not apply ${fields.join(", ")}`);
    this.name = "SaveNotAppliedError";
    this.source = source;
    this.fields = fields;
  }
}

export const isSaveNotAppliedError = (e: unknown): e is SaveNotAppliedError => e instanceof SaveNotAppliedError;

// Identity and timestamps change on every write; they are no user change to check.
const IGNORED_KEYS = new Set(["id", "createdAt", "updatedAt"]);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// An emptied text comes back as "" or null depending on the column; both mean "nothing".
const normalizeEmpty = (value: unknown) => (value === undefined || value === "" ? null : value);

function matchesSaved(sent: unknown, saved: unknown): boolean {
  if (Array.isArray(sent)) return Array.isArray(saved) && matchesList(sent, saved);
  if (isPlainObject(sent)) return isPlainObject(saved) && findUnappliedFields(sent, saved).length === 0;
  return normalizeEmpty(sent) === normalizeEmpty(saved);
}

// Order-free: each sent entry needs its own saved twin, and nothing extra may remain.
function matchesList(sent: unknown[], saved: unknown[]): boolean {
  if (sent.length !== saved.length) return false;
  const left = [...saved];
  for (const entry of sent) {
    const index = left.findIndex((candidate) => matchesSaved(entry, candidate));
    if (index === -1) return false;
    left.splice(index, 1);
  }
  return true;
}

/** The sent keys the saved state does not reflect; a key the response does not carry cannot be checked and is skipped. */
export function findUnappliedFields(sent: Record<string, unknown>, saved: Record<string, unknown>): string[] {
  return Object.keys(sent).filter(
    (key) => !IGNORED_KEYS.has(key) && key in saved && !matchesSaved(sent[key], saved[key]),
  );
}

/** Returns the saved state, or throws when the server answered success but kept something else. */
export function assertSaveApplied<T extends object>(sent: object, saved: T, source: string): T {
  const fields = findUnappliedFields(sent as Record<string, unknown>, saved as Record<string, unknown>);
  if (fields.length === 0) return saved;
  // Field names only: the values are user data.
  console.error(new SaveNotAppliedError(source, fields));
  throw new SaveNotAppliedError(source, fields);
}
