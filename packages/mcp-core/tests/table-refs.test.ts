import { describe, expect, it } from 'bun:test';
import type { Table } from '../src/api';
import { resolveTableRefs } from '../src/table-refs';

const books: Table = { id: 't-books', databaseId: 'd', name: 'books', columns: [{ id: 'b-id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'b-title', name: 'title', type: 'text' }], foreignKeys: [] };

describe('table references by name', () => {
  it('points a foreign key at a table and columns by name, and at the primary key when the target columns are left out', () => {
    const resolved = resolveTableRefs(
      { columns: [{ name: 'id', type: 'uuid', primaryKey: true }, { name: 'book_id', type: 'uuid' }], foreignKeys: [{ columnIds: ['book_id'], targetTableId: 'books' }], indexes: [{ unique: true, columns: [{ columnId: 'book_id' }] }] },
      [],
      [books],
    );
    const bookId = resolved.columns!.find((column) => column.name === 'book_id')!.id;
    expect(resolved.foreignKeys).toEqual([{ columnIds: [bookId], targetTableId: 't-books', targetColumnIds: ['b-id'] }]);
    expect(resolved.indexes![0]!.columns).toEqual([{ columnId: bookId }]);
  });

  it('keeps the stored id of a column sent without one, and leaves unknown references for the service to report', () => {
    const resolved = resolveTableRefs({ columns: [{ name: 'title', type: 'text' }], foreignKeys: [{ columnIds: ['nope'], targetTableId: 'missing', targetColumnIds: ['x'] }] }, books.columns, [books]);
    expect(resolved.columns).toEqual([{ id: 'b-title', name: 'title', type: 'text' }]);
    expect(resolved.foreignKeys).toEqual([{ columnIds: ['nope'], targetTableId: 'missing', targetColumnIds: ['x'] }]);
  });

  it('turns unique on a column into a one-column unique index and leaves the flag off the column', () => {
    const resolved = resolveTableRefs({ columns: [{ name: 'id', type: 'uuid', primaryKey: true }, { name: 'email', type: 'text', unique: true }] }, [], []);
    const email = resolved.columns!.find((column) => column.name === 'email')!;
    expect('unique' in email).toBe(false);
    expect(resolved.indexes).toEqual([{ unique: true, columns: [{ columnId: email.id }] }]);
  });

  it('adds a column unique to the stored indexes on replace, once, and keeps a given unique index as it is', () => {
    const stored = [{ unique: false, columns: [{ columnId: 'b-id' }] }];
    const added = resolveTableRefs({ columns: [{ name: 'id', type: 'uuid', primaryKey: true }, { name: 'title', type: 'text', unique: true }] }, books.columns, [books], stored);
    expect(added.indexes).toEqual([...stored, { unique: true, columns: [{ columnId: 'b-title' }] }]);
    const given = resolveTableRefs({ columns: [{ name: 'title', type: 'text', unique: true }], indexes: [{ unique: true, columns: [{ columnId: 'title' }] }] }, books.columns, [books], stored);
    expect(given.indexes).toEqual([{ unique: true, columns: [{ columnId: 'b-title' }] }]);
  });

  it('resolves target columns by name and indexes against the stored columns when no columns are sent', () => {
    const resolved = resolveTableRefs({ foreignKeys: [{ columnIds: ['id'], targetTableId: 't-books', targetColumnIds: ['id'] }], indexes: [{ unique: false, columns: [{ columnId: 'title' }] }] }, books.columns, [books, { ...books, id: 't-2' }]);
    expect(resolved.columns).toBeUndefined();
    expect(resolved.foreignKeys![0]!.targetColumnIds).toEqual(['b-id']);
    expect(resolved.indexes![0]!.columns[0]!.columnId).toBe('b-title');
  });
});
