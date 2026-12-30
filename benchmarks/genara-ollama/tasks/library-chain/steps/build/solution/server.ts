// Reference server for the chain: TASK.md and every change request up to the level in the file `level`. Not shown to the agents.
import { Database } from 'bun:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const LEVEL = Number(readFileSync(`${import.meta.dir}/level`, 'utf8'));
const file = (process.env.DATABASE_URL ?? 'file:./data/library.db').replace(/^file:/, '');
mkdirSync(dirname(file), { recursive: true });
const db = new Database(file, { create: true });
db.exec(`CREATE TABLE IF NOT EXISTS authors (id TEXT PRIMARY KEY, name TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS books (id TEXT PRIMARY KEY, title TEXT, author TEXT, isbn TEXT UNIQUE, copies INTEGER, tags TEXT);
CREATE TABLE IF NOT EXISTS kinds (id TEXT PRIMARY KEY, name TEXT UNIQUE, maxLoans INTEGER, loanDays INTEGER);
CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, kind TEXT, paid INTEGER);
CREATE TABLE IF NOT EXISTS loans (n INTEGER PRIMARY KEY, id TEXT, bookId TEXT, memberId TEXT, loanedAt TEXT, returnedAt TEXT, dueAt TEXT, renewals INTEGER, fee INTEGER);
CREATE TABLE IF NOT EXISTS reservations (n INTEGER PRIMARY KEY, id TEXT, bookId TEXT, memberId TEXT, createdAt TEXT);
INSERT OR IGNORE INTO kinds VALUES ('standard', 'standard', 3, 14), ('student', 'student', 5, 28);`);

type Row = Record<string, any>;
/** Ends the request with this status. */
class Refusal {
  constructor(readonly status: number) {}
}
const refuse = (status: number): never => {
  throw new Refusal(status);
};
const get = (sql: string, ...values: any[]): Row | null => db.query(sql).get(...values) as Row | null;
const all = (sql: string, ...values: any[]): Row[] => db.query(sql).all(...values) as Row[];
const run = (sql: string, ...values: any[]) => db.query(sql).run(...values);
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const DAY = 86_400_000;
// ISBN: exactly 10 or exactly 13 ASCII digits.
const ISBN = /^(\d{10}|\d{13})$/;
// E-mail: something@something.tld, no spaces.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// A tag: 1 to 20 lowercase letters, digits and hyphens.
const TAG = /^[a-z0-9-]{1,20}$/;
// The name of a member kind: 2 to 20 lowercase letters and hyphens.
const KIND = /^[a-z-]{2,20}$/;
// A date and a time in ISO 8601, with Z or an offset.
const DATE_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/;

const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const isWithin = (value: unknown, from: number, to = Infinity) => Number.isInteger(value) && (value as number) >= from && (value as number) <= to;
const areTags = (value: unknown) => Array.isArray(value) && value.length <= 5 && new Set(value).size === value.length && value.every((tag) => typeof tag === 'string' && TAG.test(tag));

/** Refuses a body with a field that has no rule or breaks its rule, or without one that has to be there. */
function check(body: Row | null, rules: Record<string, (value: unknown) => boolean>, required = Object.keys(rules)): Row {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return refuse(400);
  if (required.some((key) => !(key in body)) || Object.entries(body).some(([key, value]) => !rules[key]?.(value))) return refuse(400);
  return body;
}

const bookRules = (): Record<string, (value: unknown) => boolean> => ({
  title: text,
  [LEVEL >= 3 ? 'authorId' : 'author']: text,
  isbn: (value) => typeof value === 'string' && ISBN.test(value),
  copies: (value) => isWithin(value, 1),
  ...(LEVEL >= 9 ? { tags: areTags } : {}),
});

const find = (table: string, id: string) => get(`SELECT * FROM ${table} WHERE id = ?`, id) ?? refuse(404);
const active = (bookId: string) => get('SELECT count(*) n FROM loans WHERE bookId = ? AND returnedAt IS NULL', bookId)!.n as number;
const queue = (bookId: string) => all('SELECT * FROM reservations WHERE bookId = ? ORDER BY n', bookId).map(({ n, ...row }, index) => ({ ...row, position: index + 1 }) as Row);
const available = (book: Row) => book.copies - active(book.id);
const balance = (member: Row) => (get('SELECT coalesce(sum(fee), 0) n FROM loans WHERE memberId = ?', member.id)!.n as number) - member.paid;
const kindOf = (member: Row) => get('SELECT * FROM kinds WHERE name = ?', member.kind)!;

const toBook = ({ tags, ...row }: Row) => ({
  ...row,
  author: LEVEL >= 3 ? get('SELECT * FROM authors WHERE id = ?', row.author) : row.author,
  available: available(row),
  ...(LEVEL >= 9 ? { tags: JSON.parse(tags).sort() } : {}),
});
const toMember = ({ paid, kind, ...row }: Row) => ({ ...row, ...(LEVEL >= 1 ? { kind } : {}), ...(LEVEL >= 7 ? { balance: balance({ ...row, paid }) } : {}) });
const toLoan = ({ n, dueAt, renewals, fee, ...row }: Row) => ({ ...row, ...(LEVEL >= 2 ? { dueAt, renewals } : {}), ...(LEVEL >= 7 ? { fee } : {}) });

function listBooks(query: URLSearchParams): Response {
  const books = all('SELECT * FROM books ORDER BY title, id').map(toBook) as Row[];
  if (LEVEL < 6) return json(200, books);
  const rules: Record<string, (value: string) => boolean> = {
    // Digits only, no sign, no fraction.
    limit: (value) => /^\d+$/.test(value) && isWithin(Number(value), 1, 100),
    offset: (value) => /^\d+$/.test(value),
    search: () => true,
    available: (value) => value === 'true' || value === 'false',
    ...(LEVEL >= 9 ? { tag: () => true } : {}),
  };
  if ([...query].some(([key, value]) => !rules[key]?.(value))) return refuse(400);
  const [search, free, tag] = [query.get('search')?.toLowerCase() ?? '', query.get('available'), query.get('tag')];
  const found = books.filter((book) => book.title.toLowerCase().includes(search) && (free === null || String(book.available > 0) === free) && (tag === null || book.tags.includes(tag)));
  const offset = Number(query.get('offset') ?? 0);
  return json(200, { items: found.slice(offset, offset + Number(query.get('limit') ?? 20)), total: found.length });
}

function handleBooks(method: string, id: string | undefined, sub: string | undefined, body: Row | null, query: URLSearchParams): Response {
  const checkLinks = (given: Row, own?: string) => {
    if (given.authorId !== undefined) find('authors', given.authorId);
    if (given.isbn !== undefined && get('SELECT 1 FROM books WHERE isbn = ? AND id IS NOT ?', given.isbn, own ?? null)) refuse(409);
  };
  if (!id) {
    if (method === 'GET') return listBooks(query);
    if (method !== 'POST') return refuse(404);
    const given = check(body, bookRules(), Object.keys(bookRules()).filter((key) => key !== 'tags'));
    checkLinks(given);
    const row = { id: crypto.randomUUID(), title: given.title, author: given.authorId ?? given.author, isbn: given.isbn, copies: given.copies, tags: JSON.stringify(given.tags ?? []) };
    run('INSERT INTO books VALUES (?, ?, ?, ?, ?, ?)', ...Object.values(row));
    return json(201, toBook(row));
  }
  if (method === 'PATCH' && LEVEL >= 8 && !sub) {
    const given = check(body, bookRules(), []);
    if (Object.keys(given).length === 0) refuse(400);
    const book = find('books', id);
    checkLinks(given, id);
    if (given.copies !== undefined && given.copies < active(id)) refuse(409);
    const { authorId, tags, ...rest } = given;
    const next: Row = { ...book, ...rest, ...(authorId === undefined ? {} : { author: authorId }), ...(tags === undefined ? {} : { tags: JSON.stringify(tags) }) };
    run('UPDATE books SET title = ?, author = ?, isbn = ?, copies = ?, tags = ? WHERE id = ?', next.title, next.author, next.isbn, next.copies, next.tags, id);
    return json(200, toBook(next));
  }
  if (sub === 'reservations' && LEVEL >= 4 && method === 'POST') {
    const { memberId } = check(body, { memberId: text });
    const book = find('books', id);
    find('members', memberId);
    const line = queue(id);
    const isReader = get('SELECT 1 FROM loans WHERE bookId = ? AND memberId = ? AND returnedAt IS NULL', id, memberId);
    if (isReader || line.some((each) => each.memberId === memberId) || available(book) > line.length) refuse(409);
    run('INSERT INTO reservations (id, bookId, memberId, createdAt) VALUES (?, ?, ?, ?)', crypto.randomUUID(), id, memberId, new Date().toISOString());
    return json(201, queue(id).at(-1));
  }
  const book = find('books', id);
  if (sub === 'reservations' && LEVEL >= 4 && method === 'GET') return json(200, queue(id));
  if (sub === 'loans' && LEVEL >= 5 && method === 'GET') return json(200, all('SELECT * FROM loans WHERE bookId = ? ORDER BY loanedAt DESC, n DESC', id).map(toLoan));
  if (sub) return refuse(404);
  if (method === 'GET') return json(200, toBook(book));
  if (method !== 'DELETE') return refuse(404);
  if (active(id) > 0) refuse(409);
  run('DELETE FROM reservations WHERE bookId = ?', id);
  run('DELETE FROM books WHERE id = ?', id);
  return json(204);
}

function handleMembers(method: string, id: string | undefined, sub: string | undefined, body: Row | null): Response {
  const isKind = (value: unknown) => (LEVEL >= 10 ? typeof value === 'string' : value === 'standard' || value === 'student');
  const findKind = (name: string) => get('SELECT * FROM kinds WHERE name = ?', name) ?? refuse(404);
  if (!id) {
    if (method !== 'POST') return refuse(404);
    const given = check(body, { name: text, email: (value) => typeof value === 'string' && EMAIL.test(value), ...(LEVEL >= 1 ? { kind: isKind } : {}) }, ['name', 'email']);
    const row = { id: crypto.randomUUID(), name: given.name, email: given.email, kind: given.kind ?? 'standard', paid: 0 };
    findKind(row.kind);
    if (get('SELECT 1 FROM members WHERE email = ?', given.email)) refuse(409);
    run('INSERT INTO members VALUES (?, ?, ?, ?, ?)', ...Object.values(row));
    return json(201, toMember(row));
  }
  if (sub === 'payments' && LEVEL >= 7 && method === 'POST') {
    const { amount } = check(body, { amount: (value) => isWithin(value, 1) });
    const member = find('members', id);
    if (amount > balance(member)) refuse(409);
    run('UPDATE members SET paid = paid + ? WHERE id = ?', amount, id);
    return json(200, toMember(find('members', id)));
  }
  if (!sub && LEVEL >= 10 && method === 'PATCH') {
    const { kind } = check(body, { kind: isKind });
    find('members', id);
    findKind(kind);
    run('UPDATE members SET kind = ? WHERE id = ?', kind, id);
    return json(200, toMember(find('members', id)));
  }
  const member = find('members', id);
  if (sub === 'loans' && method === 'GET') return json(200, all(`SELECT * FROM loans WHERE memberId = ? AND returnedAt IS NULL ORDER BY ${LEVEL >= 2 ? 'dueAt, n' : 'n'}`, id).map(toLoan));
  if (sub) return refuse(404);
  if (method === 'GET') return json(200, toMember(member));
  if (method !== 'DELETE' || LEVEL < 5) return refuse(404);
  if (get('SELECT 1 FROM loans WHERE memberId = ? AND returnedAt IS NULL', id) || (LEVEL >= 7 && balance(member) > 0)) refuse(409);
  run('DELETE FROM reservations WHERE memberId = ?', id);
  run('UPDATE loans SET memberId = NULL WHERE memberId = ?', id);
  run('DELETE FROM members WHERE id = ?', id);
  return json(204);
}

function handleLoans(id: string | undefined, sub: string | undefined, body: Row | null): Response {
  const isBlocked = (member: Row) => LEVEL >= 7 && balance(member) >= 1000;
  if (!id) {
    const given = check(body, { bookId: text, memberId: text });
    const [book, member] = [find('books', given.bookId), find('members', given.memberId)];
    const line = queue(book.id);
    const position = line.find((each) => each.memberId === member.id)?.position ?? line.length + 1;
    const { maxLoans, loanDays } = kindOf(member);
    if (available(book) < position || isBlocked(member) || get('SELECT count(*) n FROM loans WHERE memberId = ? AND returnedAt IS NULL', member.id)!.n >= maxLoans) refuse(409);
    const [loan, now] = [crypto.randomUUID(), Date.now()];
    run('INSERT INTO loans (id, bookId, memberId, loanedAt, dueAt, renewals) VALUES (?, ?, ?, ?, ?, 0)', loan, book.id, member.id, new Date(now).toISOString(), new Date(now + loanDays * DAY).toISOString());
    run('DELETE FROM reservations WHERE bookId = ? AND memberId = ?', book.id, member.id);
    return json(201, toLoan(find('loans', loan)));
  }
  if (sub === 'renew' && LEVEL >= 2) {
    const loan = find('loans', id);
    if (loan.returnedAt || loan.renewals >= 2 || queue(loan.bookId).length > 0) refuse(409);
    const member = find('members', loan.memberId);
    if (isBlocked(member)) refuse(409);
    run('UPDATE loans SET dueAt = ?, renewals = renewals + 1 WHERE id = ?', new Date(Date.parse(loan.dueAt) + kindOf(member).loanDays * DAY).toISOString(), id);
    return json(200, toLoan(find('loans', id)));
  }
  if (sub !== 'return') return refuse(404);
  const given = LEVEL >= 7 ? check(body ?? {}, { returnedAt: (value) => typeof value === 'string' && DATE_TIME.test(value) && !Number.isNaN(Date.parse(value)) }, []) : {};
  const loan = find('loans', id);
  const at = given.returnedAt === undefined ? Date.now() : Date.parse(given.returnedAt);
  if (loan.returnedAt || at < Date.parse(loan.loanedAt)) refuse(409);
  run('UPDATE loans SET returnedAt = ?, fee = ? WHERE id = ?', new Date(at).toISOString(), LEVEL >= 7 ? Math.max(0, Math.ceil((at - Date.parse(loan.dueAt)) / DAY)) * 50 : null, id);
  return json(200, toLoan(find('loans', id)));
}

function handleAuthors(method: string, id: string | undefined, body: Row | null): Response {
  if (!id && method === 'GET') return json(200, all('SELECT * FROM authors ORDER BY name'));
  if (!id) {
    const { name } = check(body, { name: text });
    if (get('SELECT 1 FROM authors WHERE name = ?', name)) refuse(409);
    const row = { id: crypto.randomUUID(), name };
    run('INSERT INTO authors VALUES (?, ?)', row.id, row.name);
    return json(201, row);
  }
  const author = find('authors', id);
  if (method === 'GET') return json(200, author);
  if (get('SELECT 1 FROM books WHERE author = ?', id)) refuse(409);
  run('DELETE FROM authors WHERE id = ?', id);
  return json(204);
}

function handleKinds(method: string, id: string | undefined, body: Row | null): Response {
  const numbers = { maxLoans: (value: unknown) => isWithin(value, 1, 50), loanDays: (value: unknown) => isWithin(value, 1, 365) };
  if (!id && method === 'GET') return json(200, all('SELECT * FROM kinds'));
  if (!id) {
    const given = check(body, { name: (value) => typeof value === 'string' && KIND.test(value), ...numbers });
    if (get('SELECT 1 FROM kinds WHERE name = ?', given.name)) refuse(409);
    const row = { id: crypto.randomUUID(), name: given.name, maxLoans: given.maxLoans, loanDays: given.loanDays };
    run('INSERT INTO kinds VALUES (?, ?, ?, ?)', ...Object.values(row));
    return json(201, row);
  }
  if (method === 'PATCH') {
    const given = check(body, numbers, []);
    if (Object.keys(given).length === 0) refuse(400);
    const next: Row = { ...find('kinds', id), ...given };
    run('UPDATE kinds SET maxLoans = ?, loanDays = ? WHERE id = ?', next.maxLoans, next.loanDays, id);
    return json(200, next);
  }
  if (method !== 'DELETE') return refuse(404);
  const kind = find('kinds', id);
  if (kind.name === 'standard' || get('SELECT 1 FROM members WHERE kind = ?', kind.name)) refuse(409);
  run('DELETE FROM kinds WHERE id = ?', id);
  return json(204);
}

function countTags(): Row[] {
  const counts = new Map<string, number>();
  for (const { tags } of all('SELECT tags FROM books')) for (const tag of JSON.parse(tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].sort(([left], [right]) => (left < right ? -1 : 1)).map(([tag, books]) => ({ tag, books }));
}

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: '127.0.0.1',
  async fetch(request) {
    const url = new URL(request.url);
    const [area, id, sub] = url.pathname.split('/').filter(Boolean);
    const { method } = request;
    const body: Row | null = method === 'POST' || method === 'PATCH' ? await request.json().catch(() => null) : null;
    try {
      if (area === 'books') return handleBooks(method, id, sub, body, url.searchParams);
      if (area === 'members') return handleMembers(method, id, sub, body);
      if (area === 'loans' && method === 'POST') return handleLoans(id, sub, body);
      if (area === 'authors' && LEVEL >= 3) return handleAuthors(method, id, body);
      if (area === 'member-kinds' && LEVEL >= 10) return handleKinds(method, id, body);
      if (area === 'tags' && LEVEL >= 9 && method === 'GET') return json(200, countTags());
      if (area === 'reservations' && LEVEL >= 4 && method === 'DELETE') {
        find('reservations', id ?? '');
        run('DELETE FROM reservations WHERE id = ?', id);
        return json(204);
      }
      return json(404);
    } catch (error) {
      if (error instanceof Refusal) return json(error.status);
      throw error;
    }
  },
});
