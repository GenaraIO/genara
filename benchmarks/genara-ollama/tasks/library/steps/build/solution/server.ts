// Reference server for TASK.md: proves the acceptance check is passable. Not shown to the agents.
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const file = (process.env.DATABASE_URL ?? 'file:./data/library.db').replace(/^file:/, '');
mkdirSync(dirname(file), { recursive: true });
const db = new Database(file, { create: true });
db.exec(`CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, title TEXT, author TEXT, isbn TEXT UNIQUE, copies INTEGER);
CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS loans (id TEXT PRIMARY KEY, book_id TEXT, member_id TEXT, loaned_at TEXT, returned_at TEXT);`);

type Row = Record<string, any>;
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const active = (bookId: string) => (db.query('SELECT count(*) n FROM loans WHERE book_id = ? AND returned_at IS NULL').get(bookId) as Row).n as number;
const toBook = (row: Row) => ({ id: row.id, title: row.title, author: row.author, isbn: row.isbn, copies: row.copies, available: row.copies - active(row.id) });
const toLoan = (row: Row) => ({ id: row.id, bookId: row.book_id, memberId: row.member_id, loanedAt: row.loaned_at, returnedAt: row.returned_at });
const onlyKeys = (body: Row, keys: string[]) => body && typeof body === 'object' && Object.keys(body).every((key) => keys.includes(key));
const text = (value: unknown) => typeof value === 'string' && value.length > 0;
// ISBN: exactly 10 or exactly 13 ASCII digits.
const ISBN = /^(\d{10}|\d{13})$/;
// E-mail: something@something.tld, no spaces.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: '127.0.0.1',
  async fetch(request) {
    const path = new URL(request.url).pathname.split('/').filter(Boolean);
    const body: Row = request.method === 'POST' ? await request.json().catch(() => null) : null;
    const [area, id, sub] = path;
    if (area === 'books') {
      if (!id && request.method === 'POST') {
        if (!onlyKeys(body, ['title', 'author', 'isbn', 'copies']) || !text(body.title) || !text(body.author) || typeof body.isbn !== 'string' || !ISBN.test(body.isbn) || !Number.isInteger(body.copies) || body.copies < 1) return json(400);
        if (db.query('SELECT 1 FROM books WHERE isbn = ?').get(body.isbn)) return json(409);
        const row = { id: crypto.randomUUID(), ...body };
        db.query('INSERT INTO books VALUES (?, ?, ?, ?, ?)').run(row.id, row.title, row.author, row.isbn, row.copies);
        return json(201, toBook(row));
      }
      if (!id && request.method === 'GET') return json(200, (db.query('SELECT * FROM books').all() as Row[]).map(toBook));
      const book = db.query('SELECT * FROM books WHERE id = ?').get(id ?? '') as Row | null;
      if (!book) return json(404);
      if (request.method === 'GET') return json(200, toBook(book));
      if (request.method === 'DELETE') {
        if (active(book.id) > 0) return json(409);
        db.query('DELETE FROM books WHERE id = ?').run(book.id);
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
      const member = db.query('SELECT * FROM members WHERE id = ?').get(id ?? '') as Row | null;
      if (!member) return json(404);
      if (sub === 'loans') return json(200, (db.query('SELECT * FROM loans WHERE member_id = ? AND returned_at IS NULL').all(member.id) as Row[]).map(toLoan));
      return json(200, member);
    }
    if (area === 'loans' && request.method === 'POST') {
      if (!id) {
        if (!onlyKeys(body, ['bookId', 'memberId']) || !text(body.bookId) || !text(body.memberId)) return json(400);
        const book = db.query('SELECT * FROM books WHERE id = ?').get(body.bookId) as Row | null;
        const member = db.query('SELECT * FROM members WHERE id = ?').get(body.memberId) as Row | null;
        if (!book || !member) return json(404);
        if (active(book.id) >= book.copies) return json(409);
        if ((db.query('SELECT count(*) n FROM loans WHERE member_id = ? AND returned_at IS NULL').get(member.id) as Row).n >= 3) return json(409);
        const row = { id: crypto.randomUUID(), book_id: book.id, member_id: member.id, loaned_at: new Date().toISOString(), returned_at: null };
        db.query('INSERT INTO loans VALUES (?, ?, ?, ?, ?)').run(row.id, row.book_id, row.member_id, row.loaned_at, null);
        return json(201, toLoan(row));
      }
      if (sub === 'return') {
        const loan = db.query('SELECT * FROM loans WHERE id = ?').get(id) as Row | null;
        if (!loan) return json(404);
        if (loan.returned_at) return json(409);
        loan.returned_at = new Date().toISOString();
        db.query('UPDATE loans SET returned_at = ? WHERE id = ?').run(loan.returned_at, loan.id);
        return json(200, toLoan(loan));
      }
    }
    return json(404);
  },
});
