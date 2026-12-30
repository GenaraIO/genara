import type { TableRow } from '../../../packages/cli-kit/src/short-forms';
import type { ApplyChange } from './apply.js';
import { KINDS, writeKind, writeThing, type Entry, type Names } from './lines.js';

// What an apply changed, in the words the model is written in: the fields and columns that came and went.

/** A stored entry before and after an apply; one that is new has no before. */
export type ChangedRow = { before?: Entry; after: Entry };

type Column = { id: string; name: string; type: string };

const readColumns = (table: Entry | undefined): Column[] => (table?.columns ?? []) as Column[];

// `name:`, `name?:` or `name=` at the start, or a status: what a word is about, so that its old and its new form are one change.
const SUBJECT = /^(?:[A-Za-z_$][\w$-]*(?=\??:)|(?!(?:unique|index)=)[A-Za-z]+=|[1-5]\d\d\b)/;

const readSubject = (word: string): string => SUBJECT.exec(word)?.[0] ?? word;

/** The words that went and came, each old form in front of its new one. */
export function compareWords(before: string[], after: string[]): string[] {
  const left = before.filter((word) => !after.includes(word));
  const came = after.filter((word) => !before.includes(word));
  const subjects = new Set(came.map(readSubject));
  return [
    ...left.filter((word) => !subjects.has(readSubject(word))).map((word) => `- ${word}`),
    ...came.flatMap((word) => [...left.filter((old) => readSubject(old) === readSubject(word)).map((old) => `- ${old}`), `+ ${word}`]),
  ];
}

/** References over several columns, which no word of a line can say. */
const listWideReferences = (table: Entry): string[] => {
  const names = new Map(readColumns(table).map((column) => [column.id, column.name]));
  return ((table.foreignKeys ?? []) as { columnIds: string[] }[]).filter((key) => key.columnIds.length > 1).map((key) => `reference of ${key.columnIds.map((id) => names.get(id) ?? id).join(', ')}`);
};

/** The columns that have a new name and keep their id, and with it their rows: old name by id. A repaired one had another id before. */
function findRenamed(before: Entry, after: Entry, pulled: TableRow | undefined): Map<string, string> {
  const renamed = new Map<string, string>();
  for (const { id, name } of readColumns(after)) {
    const same = readColumns(before).find((column) => column.id === id);
    const old = same?.name ?? (readColumns(before).some((column) => column.name === name) ? pulled?.columns?.find((column) => column.id === id)?.name : undefined);
    if (old !== undefined && old !== name) renamed.set(id, old);
  }
  return renamed;
}

/** One column that went and one of its type that came, each the only one: perhaps the same under a new name. */
function findLostName(before: Entry, after: Entry, pulled: TableRow | undefined): { old: string; name: string } | undefined {
  const isIn = (columns: { id: string }[], { id }: Column): boolean => columns.some((column) => column.id === id);
  // A column no pull has seen holds no rows yet.
  const gone = readColumns(before).filter((column) => !isIn(readColumns(after), column) && isIn(pulled?.columns ?? [], column));
  const come = readColumns(after).filter((column) => !isIn(readColumns(before), column));
  const pairs = gone.flatMap((old) => {
    const [first, ...others] = come.filter(({ type }) => type === old.type);
    return first && others.length === 0 && gone.filter(({ type }) => type === old.type).length === 1 ? [{ old: old.name, name: first.name }] : [];
  });
  return pairs[0];
}

/** The entry before the change with the columns under the names they have now, so that a new name is no other column. */
const renameColumns = (table: Entry, after: Entry, renamed: ReadonlyMap<string, string>): Entry =>
  renamed.size === 0 ? table : { ...table, columns: readColumns(table).map((column) => ({ ...column, name: readColumns(after).find(({ id }) => id === column.id)?.name ?? column.name })) };

/** Adds to each change what it did: the line of what is new, the words that differ in what was there. */
export function describeChanges(rows: ReadonlyMap<ApplyChange, ChangedRow>, names: Names, readPulled: (tableId: string) => TableRow | undefined = () => undefined): void {
  for (const [change, { before, after }] of rows) {
    const kind = KINDS.find((each) => each.resource === change.resource && each.write);
    if (!kind) continue;
    if (!before) {
      change.line = writeThing(kind, after, names);
      continue;
    }
    if (change.action !== 'update') continue;
    const isTable = change.resource === 'tables';
    const pulled = isTable ? readPulled(String(after.id)) : undefined;
    const renamed = isTable ? findRenamed(before, after, pulled) : new Map<string, string>();
    const write = (row: Entry): string[] => [...writeKind(kind, row, names), ...(isTable ? listWideReferences(row) : [])];
    const differences = [
      ...readColumns(after).filter(({ id }) => renamed.has(id)).map(({ id, name }) => `${renamed.get(id)} is now ${name}, the rows stay`),
      ...compareWords(write(renameColumns(before, after, renamed)), write(after)),
    ];
    if (differences.length > 0) change.differences = differences;
    const lost = isTable ? findLostName(before, after, pulled) : undefined;
    if (lost !== undefined) change.hint = `renamed? then its rows are lost: write from=${lost.old} behind ${lost.name} and apply again`;
  }
}
