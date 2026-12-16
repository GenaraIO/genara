// A lower-case SQL identifier: letter or underscore first, then letters, digits, underscores; 63 at most. Anything else is refused by the project service.
const SQL_IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

/** bookId, BookLoans, HTTPCode or due-date as the snake_case name the project service accepts; a name it cannot fix stays as given. */
export function toSqlName(name: string): string {
  if (SQL_IDENTIFIER.test(name)) return name;
  const snake = name
    // An upper-case run before a capitalised word ends one letter early: HTTPCode becomes HTTP_Code.
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    // A lower-case letter or digit before an upper-case letter starts a word: bookId becomes book_Id.
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    // Runs of dashes, spaces and dots become one underscore.
    .replace(/[-\s.]+/g, '_')
    .toLowerCase();
  return SQL_IDENTIFIER.test(snake) ? snake : name;
}

type NamedTable = { name?: string; columns?: { name: string }[]; indexes?: { name?: string }[] };

/** Renames a table, its columns and its indexes to SQL names and lists each change as "from → to". */
export function renameToSql<T extends NamedTable>(table: T): { table: T; renamed: string[] } {
  const renamed: string[] = [];
  const fix = (name: string) => {
    const sql = toSqlName(name);
    if (sql !== name) renamed.push(`${name} → ${sql}`);
    return sql;
  };
  return {
    table: {
      ...table,
      ...(table.name !== undefined && { name: fix(table.name) }),
      ...(table.columns && { columns: table.columns.map((column) => ({ ...column, name: fix(column.name) })) }),
      ...(table.indexes && { indexes: table.indexes.map((index) => (index.name === undefined ? index : { ...index, name: fix(index.name) })) }),
    },
    renamed,
  };
}

/** The note of a table call that renamed something; undefined when nothing changed. */
export const buildRenameNote = (renamed: string[]): string | undefined =>
  renamed.length ? `Table, column and index names are lower-case SQL identifiers (snake_case); renamed ${renamed.join(', ')}. References by the old name still resolve.` : undefined;
