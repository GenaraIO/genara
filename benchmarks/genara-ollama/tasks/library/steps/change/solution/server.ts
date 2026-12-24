// Reference server for TASK.md as changed by task/CHANGE.md: proves the change check is passable. Not shown to the agents.
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Strip the "file:" prefix of DATABASE_URL to get a plain path.
const file = (process.env.DATABASE_URL ?? 'file:./data/library.db').replace(/^file:/, '');
mkdirSync(dirname(file), { recursive: true });
const db = new Database(file, { create: true });
db.exec(`CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, title TEXT, author TEXT, isbn TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS branches (id TEXT PRIMARY KEY, name TEXT, code TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS stock (branch_id TEXT, book_id TEXT, copies INTEGER, PRIMARY KEY (branch_id, book_id));
CREATE TABLE IF NOT EXISTS loans (id TEXT PRIMARY KEY, book_id TEXT, member_id TEXT, branch_id TEXT, loaned_at TEXT, returned_at TEXT, return_branch_id TEXT);
CREATE TABLE IF NOT EXISTS transfers (id TEXT PRIMARY KEY, book_id TEXT, from_branch_id TEXT, to_branch_id TEXT, copies INTEGER, transferred_at TEXT);`);

type Row = Record<string, any>;
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const lent = (branchId: string, bookId: string) => (db.query('SELECT count(*) n FROM loans WHERE branch_id = ? AND book_id = ? AND returned_at IS NULL').get(branchId, bookId) as Row).n as number;
const toEntry = (row: Row) => ({ branchId: row.branch_id, bookId: row.book_id, copies: row.copies, available: row.copies - lent(row.branch_id, row.book_id) });
const readEntry = (branchId: string, bookId: string) => toEntry((db.query('SELECT * FROM stock WHERE branch_id = ? AND book_id = ?').get(branchId, bookId) as Row | null) ?? { branch_id: branchId, book_id: bookId, copies: 0 });
const addCopies = (branchId: string, bookId: string, copies: number) =>
  db.query('INSERT INTO stock VALUES (?, ?, ?) ON CONFLICT (branch_id, book_id) DO UPDATE SET copies = copies + excluded.copies').run(branchId, bookId, copies);
const toBook = (row: Row) => {
  const branches = (db.query('SELECT s.* FROM stock s JOIN branches b ON b.id = s.branch_id WHERE s.book_id = ? AND s.copies > 0 ORDER BY b.code').all(row.id) as Row[]).map(toEntry);
  const sum = (key: 'copies' | 'available') => branches.reduce((total, entry) => total + entry[key], 0);
  return { id: row.id, title: row.title, author: row.author, isbn: row.isbn, copies: sum('copies'), available: sum('available'), branches };
};
const toLoan = (row: Row) => ({ id: row.id, bookId: row.book_id, memberId: row.member_id, branchId: row.branch_id, loanedAt: row.loaned_at, returnedAt: row.returned_at, returnBranchId: row.return_branch_id });
const onlyKeys = (body: Row, keys: string[]) => body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).every((key) => keys.includes(key));
const text = (value: unknown) => typeof value === 'string' && value.length > 0;
const count = (value: unknown) => Number.isInteger(value) && (value as number) >= 1;
const find = (table: string, id: unknown) => (typeof id === 'string' ? (db.query(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Row | null) : null);
// ISBN: exactly 10 or exactly 13 ASCII digits.
const ISBN = /^(\d{10}|\d{13})$/;
// E-mail: something@something.tld, no spaces.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Branch code: 2 to 8 uppercase ASCII letters or digits; lowercase, spaces and symbols are rejected.
const CODE = /^[A-Z0-9]{2,8}$/;

async function readBody(request: Request): Promise<Row | null | undefined> {
  const raw = await request.text();
  if (raw.trim() === '') return undefined;
  try { return JSON.parse(raw); } catch { return null; }
}

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: '127.0.0.1',
  async fetch(request) {
    const path = new URL(request.url).pathname.split('/').filter(Boolean);
    const raw = request.method === 'POST' ? await readBody(request) : undefined;
    const body = (raw ?? null) as Row;
    const [area, id, sub] = path;
    if (area === 'books') {
      if (!id && request.method === 'POST') {
        if (!onlyKeys(body, ['title', 'author', 'isbn']) || !text(body.title) || !text(body.author) || typeof body.isbn !== 'string' || !ISBN.test(body.isbn)) return json(400);
        if (db.query('SELECT 1 FROM books WHERE isbn = ?').get(body.isbn)) return json(409);
        const row = { id: crypto.randomUUID(), title: body.title, author: body.author, isbn: body.isbn };
        db.query('INSERT INTO books VALUES (?, ?, ?, ?)').run(row.id, row.title, row.author, row.isbn);
        return json(201, toBook(row));
      }
      if (!id && request.method === 'GET') return json(200, (db.query('SELECT * FROM books').all() as Row[]).map(toBook));
      const book = find('books', id ?? '');
      if (!book) return json(404);
      if (request.method === 'GET') return json(200, toBook(book));
      if (request.method === 'DELETE') {
        if (db.query('SELECT 1 FROM loans WHERE book_id = ? AND returned_at IS NULL').get(book.id)) return json(409);
        db.query('DELETE FROM stock WHERE book_id = ?').run(book.id);
        db.query('DELETE FROM books WHERE id = ?').run(book.id);
        return json(204);
      }
    }
    if (area === 'branches') {
      if (!id && request.method === 'POST') {
        if (!onlyKeys(body, ['name', 'code']) || !text(body.name) || typeof body.code !== 'string' || !CODE.test(body.code)) return json(400);
        if (db.query('SELECT 1 FROM branches WHERE code = ?').get(body.code)) return json(409);
        const row = { id: crypto.randomUUID(), name: body.name, code: body.code };
        db.query('INSERT INTO branches VALUES (?, ?, ?)').run(row.id, row.name, row.code);
        return json(201, row);
      }
      if (!id && request.method === 'GET') return json(200, db.query('SELECT * FROM branches').all());
      if (sub === 'stock' && request.method === 'POST' && !(onlyKeys(body, ['bookId', 'copies']) && text(body.bookId) && count(body.copies))) return json(400);
      const branch = find('branches', id ?? '');
      if (!branch) return json(404);
      if (sub === 'stock') {
        if (request.method === 'GET') return json(200, (db.query('SELECT * FROM stock WHERE branch_id = ? AND copies > 0').all(branch.id) as Row[]).map(toEntry));
        if (!find('books', body.bookId)) return json(404);
        addCopies(branch.id, body.bookId, body.copies);
        return json(200, readEntry(branch.id, body.bookId));
      }
      if (request.method === 'GET') return json(200, branch);
      if (request.method === 'DELETE') {
        if ((db.query('SELECT coalesce(sum(copies), 0) n FROM stock WHERE branch_id = ?').get(branch.id) as Row).n > 0) return json(409);
        db.query('DELETE FROM stock WHERE branch_id = ?').run(branch.id);
        db.query('DELETE FROM branches WHERE id = ?').run(branch.id);
        return json(204);
      }
    }
    if (area === 'members') {
      if (!id && request.method === 'POST') {
        if (!onlyKeys(body, ['name', 'email']) || !text(body.name) || typeof body.email !== 'string' || !EMAIL.test(body.email)) return json(400);
        if (db.query('SELECT 1 FROM members WHERE email = ?').get(body.email)) return json(409);
        const row = { id: crypto.randomUUID(), name: body.name, email: body.email };
        db.query('INSERT INTO members VALUES (?, ?, ?)').run(row.id, row.name, row.email);
        return json(201, row);
      }
      const member = find('members', id ?? '');
      if (!member) return json(404);
      if (sub === 'loans') return json(200, (db.query('SELECT * FROM loans WHERE member_id = ? AND returned_at IS NULL').all(member.id) as Row[]).map(toLoan));
      return json(200, member);
    }
    if (area === 'loans' && request.method === 'POST') {
      if (!id) {
        if (!onlyKeys(body, ['bookId', 'memberId', 'branchId']) || !text(body.bookId) || !text(body.memberId) || !text(body.branchId)) return json(400);
        const book = find('books', body.bookId);
        const member = find('members', body.memberId);
        const branch = find('branches', body.branchId);
        if (!book || !member || !branch) return json(404);
        if (readEntry(branch.id, book.id).available < 1) return json(409);
        if ((db.query('SELECT count(*) n FROM loans WHERE member_id = ? AND returned_at IS NULL').get(member.id) as Row).n >= 3) return json(409);
        const row = { id: crypto.randomUUID(), book_id: book.id, member_id: member.id, branch_id: branch.id, loaned_at: new Date().toISOString(), returned_at: null, return_branch_id: null };
        db.query('INSERT INTO loans VALUES (?, ?, ?, ?, ?, ?, ?)').run(row.id, row.book_id, row.member_id, row.branch_id, row.loaned_at, null, null);
        return json(201, toLoan(row));
      }
      if (sub === 'return') {
        const given = raw === undefined ? {} : raw;
        if (!onlyKeys(given as Row, ['branchId']) || ('branchId' in (given as Row) && !text((given as Row).branchId))) return json(400);
        const loan = find('loans', id);
        if (!loan) return json(404);
        const target = (given as Row).branchId === undefined ? loan.branch_id : (given as Row).branchId;
        if (!find('branches', target)) return json(404);
        if (loan.returned_at) return json(409);
        loan.returned_at = new Date().toISOString();
        loan.return_branch_id = target;
        db.transaction(() => {
          db.query('UPDATE loans SET returned_at = ?, return_branch_id = ? WHERE id = ?').run(loan.returned_at, target, loan.id);
          if (target !== loan.branch_id) {
            addCopies(loan.branch_id, loan.book_id, -1);
            addCopies(target, loan.book_id, 1);
          }
        })();
        return json(200, toLoan(loan));
      }
    }
    if (area === 'transfers' && !id && request.method === 'POST') {
      if (!onlyKeys(body, ['bookId', 'fromBranchId', 'toBranchId', 'copies']) || !text(body.bookId) || !text(body.fromBranchId) || !text(body.toBranchId) || !count(body.copies) || body.fromBranchId === body.toBranchId) return json(400);
      const book = find('books', body.bookId);
      const from = find('branches', body.fromBranchId);
      const to = find('branches', body.toBranchId);
      if (!book || !from || !to) return json(404);
      if (readEntry(from.id, book.id).available < body.copies) return json(409);
      const row = { id: crypto.randomUUID(), bookId: book.id, fromBranchId: from.id, toBranchId: to.id, copies: body.copies as number, transferredAt: new Date().toISOString() };
      db.transaction(() => {
        addCopies(from.id, book.id, -row.copies);
        addCopies(to.id, book.id, row.copies);
        db.query('INSERT INTO transfers VALUES (?, ?, ?, ?, ?, ?)').run(row.id, row.bookId, row.fromBranchId, row.toBranchId, row.copies, row.transferredAt);
      })();
      return json(201, row);
    }
    return json(404);
  },
});
