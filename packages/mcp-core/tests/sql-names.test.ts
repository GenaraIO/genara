import { describe, expect, test } from 'bun:test';
import { buildRenameNote, renameToSql, toSqlName } from '../src/sql-names';

describe('toSqlName', () => {
  test.each([
    ['book_id', 'book_id'],
    ['bookId', 'book_id'],
    ['BookLoans', 'book_loans'],
    ['HTTPCode', 'http_code'],
    ['isbn13Code', 'isbn13_code'],
    ['due-date', 'due_date'],
    ['due date', 'due_date'],
    ['ID', 'id'],
  ])('%s becomes %s', (given, want) => {
    expect(toSqlName(given)).toBe(want);
  });

  test('a name it cannot fix stays as given', () => {
    expect(toSqlName('9lives')).toBe('9lives');
    expect(toSqlName('a'.repeat(70) + 'B')).toBe('a'.repeat(70) + 'B');
  });
});

describe('renameToSql', () => {
  test('renames table, columns and named indexes and lists each change', () => {
    const { table, renamed } = renameToSql({
      name: 'BookLoans',
      columns: [{ name: 'id' }, { name: 'bookId' }],
      indexes: [{ name: 'byBook', unique: false }, { unique: true }],
    });
    expect(table).toEqual({ name: 'book_loans', columns: [{ name: 'id' }, { name: 'book_id' }], indexes: [{ name: 'by_book', unique: false }, { unique: true }] });
    expect(renamed).toEqual(['BookLoans → book_loans', 'bookId → book_id', 'byBook → by_book']);
  });

  test('leaves out what the call left out', () => {
    expect(renameToSql({})).toEqual({ table: {}, renamed: [] });
  });
});

test('buildRenameNote names the changes, or nothing', () => {
  expect(buildRenameNote([])).toBeUndefined();
  expect(buildRenameNote(['bookId → book_id'])).toContain('renamed bookId → book_id');
});
