// Reference server for TASK.md as changed by task/CHANGE.md: proves the change check is passable. Not shown to the agents.
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Strips a leading "file:" scheme; a plain path stays as it is.
const file = (process.env.DATABASE_URL ?? 'file:./data/festival.db').replace(/^file:/, '');
mkdirSync(dirname(file), { recursive: true });
const db = new Database(file, { create: true });
db.exec(`CREATE TABLE IF NOT EXISTS venues (id TEXT PRIMARY KEY, name TEXT UNIQUE, city TEXT, capacity INTEGER);
CREATE TABLE IF NOT EXISTS stages (id TEXT PRIMARY KEY, venue_id TEXT, name TEXT, capacity INTEGER, UNIQUE (venue_id, name));
CREATE TABLE IF NOT EXISTS artists (id TEXT PRIMARY KEY, name TEXT UNIQUE, genre TEXT);
CREATE TABLE IF NOT EXISTS performances (id TEXT PRIMARY KEY, stage_id TEXT, artist_id TEXT, day INTEGER, slot INTEGER, status TEXT);
CREATE TABLE IF NOT EXISTS attendees (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE, age INTEGER);
CREATE TABLE IF NOT EXISTS ticket_types (id TEXT PRIMARY KEY, name TEXT UNIQUE, price INTEGER);
CREATE TABLE IF NOT EXISTS days (id TEXT PRIMARY KEY, name TEXT, date TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS contingents (day_id TEXT, ticket_type_id TEXT, quota INTEGER, PRIMARY KEY (day_id, ticket_type_id));
CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, attendee_id TEXT, status TEXT, voucher_id TEXT);
CREATE TABLE IF NOT EXISTS tickets (id TEXT PRIMARY KEY, order_id TEXT, ticket_type_id TEXT, day_id TEXT, scanned_at TEXT);
CREATE TABLE IF NOT EXISTS rebookings (id TEXT PRIMARY KEY, ticket_id TEXT, from_day_id TEXT, to_day_id TEXT, rebooked_at TEXT);
CREATE TABLE IF NOT EXISTS vouchers (id TEXT PRIMARY KEY, code TEXT UNIQUE, percent INTEGER, max_uses INTEGER);
CREATE TABLE IF NOT EXISTS volunteers (id TEXT PRIMARY KEY, name TEXT, email TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS shifts (id TEXT PRIMARY KEY, stage_id TEXT, day INTEGER, needed INTEGER);
CREATE TABLE IF NOT EXISTS assignments (shift_id TEXT, volunteer_id TEXT, PRIMARY KEY (shift_id, volunteer_id));
CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, performance_id TEXT, attendee_id TEXT, rating INTEGER, comment TEXT);`);

type Row = Record<string, any>;
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const one = (sql: string, ...args: any[]) => db.query(sql).get(...args) as Row | null;
const all = (sql: string, ...args: any[]) => db.query(sql).all(...args) as Row[];
const count = (sql: string, ...args: any[]) => (one(sql, ...args) as Row).n as number;
const run = (sql: string, ...args: any[]) => db.query(sql).run(...args);
const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

const onlyKeys = (body: Row, keys: string[]) => body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).every((key) => keys.includes(key));
const text = (value: unknown) => typeof value === 'string' && value.length > 0;
const int = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
// E-mail: something@something.tld, no spaces.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Voucher code: 4 to 12 characters, only uppercase A-Z and digits.
const CODE = /^[A-Z0-9]{4,12}$/;
// Date: exactly YYYY-MM-DD with zero-padded digits; other formats and times are rejected.
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const GENRES = ['rock', 'pop', 'jazz', 'electronic', 'folk'];
const isDate = (value: unknown) => {
  const match = typeof value === 'string' ? DATE.exec(value) : null;
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const toVenue = (row: Row) => ({ id: row.id, name: row.name, city: row.city, capacity: row.capacity, freeCapacity: row.capacity - count('SELECT coalesce(sum(capacity), 0) n FROM stages WHERE venue_id = ?', row.id) });
const toStage = (row: Row) => ({ id: row.id, venueId: row.venue_id, name: row.name, capacity: row.capacity });
const toPerformance = (row: Row) => ({ id: row.id, stageId: row.stage_id, artistId: row.artist_id, day: row.day, slot: row.slot, status: row.status, rating: (one('SELECT avg(rating) n FROM reviews WHERE performance_id = ?', row.id) as Row).n ?? null });
const toContingent = (row: Row) => ({ dayId: row.day_id, ticketTypeId: row.ticket_type_id, quota: row.quota, remaining: row.quota - count('SELECT count(*) n FROM tickets WHERE day_id = ? AND ticket_type_id = ?', row.day_id, row.ticket_type_id) });
const readContingent = (dayId: string, ticketTypeId: string) => toContingent(one('SELECT * FROM contingents WHERE day_id = ? AND ticket_type_id = ?', dayId, ticketTypeId) ?? { day_id: dayId, ticket_type_id: ticketTypeId, quota: 0 });
const toTicketType = (row: Row) => {
  const days = all('SELECT c.* FROM contingents c JOIN days d ON d.id = c.day_id WHERE c.ticket_type_id = ? AND c.quota > 0 ORDER BY d.date', row.id).map(toContingent);
  const sum = (key: 'quota' | 'remaining') => days.reduce((total, entry) => total + entry[key], 0);
  return { id: row.id, name: row.name, price: row.price, quota: sum('quota'), remaining: sum('remaining'), days };
};
const toOrder = (row: Row) => {
  const sum = count('SELECT coalesce(sum(t.price), 0) n FROM tickets k JOIN ticket_types t ON t.id = k.ticket_type_id WHERE k.order_id = ?', row.id);
  const voucher = row.voucher_id ? one('SELECT * FROM vouchers WHERE id = ?', row.voucher_id) : null;
  return { id: row.id, attendeeId: row.attendee_id, status: row.status, voucherId: row.voucher_id, total: voucher ? Math.floor((sum * (100 - voucher.percent)) / 100) : sum };
};
const toTicket = (row: Row) => ({ id: row.id, orderId: row.order_id, ticketTypeId: row.ticket_type_id, dayId: row.day_id, scannedAt: row.scanned_at });
const toRebooking = (row: Row) => ({ id: row.id, ticketId: row.ticket_id, fromDayId: row.from_day_id, toDayId: row.to_day_id, rebookedAt: row.rebooked_at });
const toVoucher = (row: Row) => ({ id: row.id, code: row.code, percent: row.percent, maxUses: row.max_uses, remainingUses: row.max_uses - count('SELECT count(*) n FROM orders WHERE voucher_id = ?', row.id) });
const toShift = (row: Row) => ({ id: row.id, stageId: row.stage_id, day: row.day, needed: row.needed, open: row.needed - count('SELECT count(*) n FROM assignments WHERE shift_id = ?', row.id) });
const toReview = (row: Row) => ({ id: row.id, performanceId: row.performance_id, attendeeId: row.attendee_id, rating: row.rating, comment: row.comment });

// body is undefined for an empty request body and null for broken JSON.
type Handler = (id: string | undefined, body: Row | null | undefined) => Response;
const routes: Record<string, Handler> = {
  'POST venues': (_id, body) => {
    if (!onlyKeys(body!, ['name', 'city', 'capacity']) || !text(body!.name) || !text(body!.city) || !int(body!.capacity, 1)) return json(400);
    if (one('SELECT 1 FROM venues WHERE name = ?', body!.name)) return json(409);
    const id = newId();
    run('INSERT INTO venues VALUES (?, ?, ?, ?)', id, body!.name, body!.city, body!.capacity);
    return json(201, toVenue(one('SELECT * FROM venues WHERE id = ?', id)!));
  },
  'GET venues/:id': (id) => {
    const venue = one('SELECT * FROM venues WHERE id = ?', id);
    return venue ? json(200, toVenue(venue)) : json(404);
  },
  'DELETE venues/:id': (id) => {
    if (!one('SELECT 1 FROM venues WHERE id = ?', id)) return json(404);
    if (count('SELECT count(*) n FROM stages WHERE venue_id = ?', id) > 0) return json(409);
    run('DELETE FROM venues WHERE id = ?', id);
    return json(204);
  },
  'POST stages': (_id, body) => {
    if (!onlyKeys(body!, ['venueId', 'name', 'capacity']) || !text(body!.venueId) || !text(body!.name) || !int(body!.capacity, 1)) return json(400);
    const venue = one('SELECT * FROM venues WHERE id = ?', body!.venueId);
    if (!venue) return json(404);
    if (body!.capacity > toVenue(venue).freeCapacity) return json(409);
    if (one('SELECT 1 FROM stages WHERE venue_id = ? AND name = ?', venue.id, body!.name)) return json(409);
    const row = { id: newId(), venue_id: venue.id, name: body!.name, capacity: body!.capacity };
    run('INSERT INTO stages VALUES (?, ?, ?, ?)', row.id, row.venue_id, row.name, row.capacity);
    return json(201, toStage(row));
  },
  'GET stages/:id': (id) => {
    const stage = one('SELECT * FROM stages WHERE id = ?', id);
    return stage ? json(200, toStage(stage)) : json(404);
  },
  'DELETE stages/:id': (id) => {
    if (!one('SELECT 1 FROM stages WHERE id = ?', id)) return json(404);
    if (count("SELECT count(*) n FROM performances WHERE stage_id = ? AND status = 'scheduled'", id) > 0) return json(409);
    run('DELETE FROM stages WHERE id = ?', id);
    return json(204);
  },
  'POST artists': (_id, body) => {
    if (!onlyKeys(body!, ['name', 'genre']) || !text(body!.name) || !GENRES.includes(body!.genre)) return json(400);
    if (one('SELECT 1 FROM artists WHERE name = ?', body!.name)) return json(409);
    const row = { id: newId(), name: body!.name, genre: body!.genre };
    run('INSERT INTO artists VALUES (?, ?, ?)', row.id, row.name, row.genre);
    return json(201, row);
  },
  'GET artists': () => json(200, all('SELECT * FROM artists')),
  'GET artists/:id': (id) => {
    const artist = one('SELECT * FROM artists WHERE id = ?', id);
    return artist ? json(200, artist) : json(404);
  },
  'POST performances': (_id, body) => {
    if (!onlyKeys(body!, ['stageId', 'artistId', 'day', 'slot']) || !text(body!.stageId) || !text(body!.artistId) || !int(body!.day, 1, 3) || !int(body!.slot, 1, 8)) return json(400);
    if (!one('SELECT 1 FROM stages WHERE id = ?', body!.stageId) || !one('SELECT 1 FROM artists WHERE id = ?', body!.artistId)) return json(404);
    if (one("SELECT 1 FROM performances WHERE stage_id = ? AND day = ? AND slot = ? AND status = 'scheduled'", body!.stageId, body!.day, body!.slot)) return json(409);
    const row = { id: newId(), stage_id: body!.stageId, artist_id: body!.artistId, day: body!.day, slot: body!.slot, status: 'scheduled' };
    run('INSERT INTO performances VALUES (?, ?, ?, ?, ?, ?)', row.id, row.stage_id, row.artist_id, row.day, row.slot, row.status);
    return json(201, toPerformance(row));
  },
  'GET performances/:id': (id) => {
    const performance = one('SELECT * FROM performances WHERE id = ?', id);
    return performance ? json(200, toPerformance(performance)) : json(404);
  },
  'POST performances/:id/cancel': (id) => {
    const performance = one('SELECT * FROM performances WHERE id = ?', id);
    if (!performance) return json(404);
    if (performance.status === 'cancelled') return json(409);
    run("UPDATE performances SET status = 'cancelled' WHERE id = ?", id);
    return json(200, toPerformance({ ...performance, status: 'cancelled' }));
  },
  'POST attendees': (_id, body) => {
    if (!onlyKeys(body!, ['name', 'email', 'age']) || !text(body!.name) || typeof body!.email !== 'string' || !EMAIL.test(body!.email) || !int(body!.age, 0, 120)) return json(400);
    if (one('SELECT 1 FROM attendees WHERE email = ?', body!.email)) return json(409);
    const row = { id: newId(), name: body!.name, email: body!.email, age: body!.age };
    run('INSERT INTO attendees VALUES (?, ?, ?, ?)', row.id, row.name, row.email, row.age);
    return json(201, row);
  },
  'GET attendees/:id': (id) => {
    const attendee = one('SELECT * FROM attendees WHERE id = ?', id);
    return attendee ? json(200, attendee) : json(404);
  },
  'GET attendees/:id/tickets': (id) => {
    if (!one('SELECT 1 FROM attendees WHERE id = ?', id)) return json(404);
    return json(200, all('SELECT k.* FROM tickets k JOIN orders o ON o.id = k.order_id WHERE o.attendee_id = ?', id).map(toTicket));
  },
  'POST ticket-types': (_id, body) => {
    if (!onlyKeys(body!, ['name', 'price']) || !text(body!.name) || !int(body!.price, 0)) return json(400);
    if (one('SELECT 1 FROM ticket_types WHERE name = ?', body!.name)) return json(409);
    const row = { id: newId(), name: body!.name, price: body!.price };
    run('INSERT INTO ticket_types VALUES (?, ?, ?)', row.id, row.name, row.price);
    return json(201, toTicketType(row));
  },
  'GET ticket-types': () => json(200, all('SELECT * FROM ticket_types').map(toTicketType)),
  'GET ticket-types/:id': (id) => {
    const type = one('SELECT * FROM ticket_types WHERE id = ?', id);
    return type ? json(200, toTicketType(type)) : json(404);
  },
  'POST days': (_id, body) => {
    if (!onlyKeys(body!, ['name', 'date']) || !text(body!.name) || !isDate(body!.date)) return json(400);
    if (one('SELECT 1 FROM days WHERE date = ?', body!.date)) return json(409);
    const row = { id: newId(), name: body!.name, date: body!.date };
    run('INSERT INTO days VALUES (?, ?, ?)', row.id, row.name, row.date);
    return json(201, row);
  },
  'GET days': () => json(200, all('SELECT * FROM days ORDER BY date')),
  'GET days/:id': (id) => {
    const day = one('SELECT * FROM days WHERE id = ?', id);
    return day ? json(200, day) : json(404);
  },
  'DELETE days/:id': (id) => {
    if (!one('SELECT 1 FROM days WHERE id = ?', id)) return json(404);
    if (count('SELECT coalesce(sum(quota), 0) n FROM contingents WHERE day_id = ?', id) > 0 || count('SELECT count(*) n FROM tickets WHERE day_id = ?', id) > 0) return json(409);
    run('DELETE FROM contingents WHERE day_id = ?', id);
    run('DELETE FROM days WHERE id = ?', id);
    return json(204);
  },
  'POST days/:id/contingents': (id, body) => {
    if (!onlyKeys(body!, ['ticketTypeId', 'quota']) || !text(body!.ticketTypeId) || !int(body!.quota, 1)) return json(400);
    if (!one('SELECT 1 FROM days WHERE id = ?', id) || !one('SELECT 1 FROM ticket_types WHERE id = ?', body!.ticketTypeId)) return json(404);
    run('INSERT INTO contingents VALUES (?, ?, ?) ON CONFLICT (day_id, ticket_type_id) DO UPDATE SET quota = quota + excluded.quota', id, body!.ticketTypeId, body!.quota);
    return json(200, readContingent(id!, body!.ticketTypeId));
  },
  'GET days/:id/contingents': (id) => {
    if (!one('SELECT 1 FROM days WHERE id = ?', id)) return json(404);
    return json(200, all('SELECT * FROM contingents WHERE day_id = ? AND quota > 0', id).map(toContingent));
  },
  'GET days/:id/tickets': (id) => {
    if (!one('SELECT 1 FROM days WHERE id = ?', id)) return json(404);
    return json(200, all('SELECT * FROM tickets WHERE day_id = ?', id).map(toTicket));
  },
  'POST orders': (_id, body) => {
    if (!onlyKeys(body!, ['attendeeId']) || !text(body!.attendeeId)) return json(400);
    if (!one('SELECT 1 FROM attendees WHERE id = ?', body!.attendeeId)) return json(404);
    const row = { id: newId(), attendee_id: body!.attendeeId, status: 'open', voucher_id: null };
    run('INSERT INTO orders VALUES (?, ?, ?, ?)', row.id, row.attendee_id, row.status, null);
    return json(201, toOrder(row));
  },
  'GET orders/:id': (id) => {
    const order = one('SELECT * FROM orders WHERE id = ?', id);
    return order ? json(200, toOrder(order)) : json(404);
  },
  'POST orders/:id/pay': (id) => {
    const order = one('SELECT * FROM orders WHERE id = ?', id);
    if (!order) return json(404);
    if (order.status === 'paid' || count('SELECT count(*) n FROM tickets WHERE order_id = ?', id) === 0) return json(409);
    run("UPDATE orders SET status = 'paid' WHERE id = ?", id);
    return json(200, toOrder({ ...order, status: 'paid' }));
  },
  'POST tickets': (_id, body) => {
    if (!onlyKeys(body!, ['orderId', 'ticketTypeId', 'dayId']) || !text(body!.orderId) || !text(body!.ticketTypeId) || !text(body!.dayId)) return json(400);
    const order = one('SELECT * FROM orders WHERE id = ?', body!.orderId);
    const type = one('SELECT * FROM ticket_types WHERE id = ?', body!.ticketTypeId);
    const day = one('SELECT * FROM days WHERE id = ?', body!.dayId);
    if (!order || !type || !day) return json(404);
    if (order.status !== 'open' || readContingent(day.id, type.id).remaining < 1) return json(409);
    const row = { id: newId(), order_id: order.id, ticket_type_id: type.id, day_id: day.id, scanned_at: null };
    run('INSERT INTO tickets VALUES (?, ?, ?, ?, ?)', row.id, row.order_id, row.ticket_type_id, row.day_id, null);
    return json(201, toTicket(row));
  },
  'GET tickets/:id': (id) => {
    const ticket = one('SELECT * FROM tickets WHERE id = ?', id);
    return ticket ? json(200, toTicket(ticket)) : json(404);
  },
  'POST tickets/:id/scan': (id, body) => {
    const given = body === undefined ? {} : body;
    if (!onlyKeys(given!, ['dayId']) || ('dayId' in given! && !text(given!.dayId))) return json(400);
    const ticket = one('SELECT * FROM tickets WHERE id = ?', id);
    if (!ticket) return json(404);
    if (given!.dayId !== undefined && !one('SELECT 1 FROM days WHERE id = ?', given!.dayId)) return json(404);
    if (ticket.scanned_at || one('SELECT status FROM orders WHERE id = ?', ticket.order_id)?.status !== 'paid') return json(409);
    if (given!.dayId !== undefined && given!.dayId !== ticket.day_id) return json(409);
    ticket.scanned_at = now();
    run('UPDATE tickets SET scanned_at = ? WHERE id = ?', ticket.scanned_at, id);
    return json(200, toTicket(ticket));
  },
  'GET tickets/:id/rebookings': (id) => {
    if (!one('SELECT 1 FROM tickets WHERE id = ?', id)) return json(404);
    return json(200, all('SELECT * FROM rebookings WHERE ticket_id = ? ORDER BY rowid', id).map(toRebooking));
  },
  'POST rebookings': (_id, body) => {
    if (!onlyKeys(body!, ['ticketId', 'dayId']) || !text(body!.ticketId) || !text(body!.dayId)) return json(400);
    const ticket = one('SELECT * FROM tickets WHERE id = ?', body!.ticketId);
    const day = one('SELECT * FROM days WHERE id = ?', body!.dayId);
    if (!ticket || !day) return json(404);
    if (ticket.scanned_at || ticket.day_id === day.id || readContingent(day.id, ticket.ticket_type_id).remaining < 1) return json(409);
    const row = { id: newId(), ticket_id: ticket.id, from_day_id: ticket.day_id, to_day_id: day.id, rebooked_at: now() };
    db.transaction(() => {
      run('UPDATE tickets SET day_id = ? WHERE id = ?', day.id, ticket.id);
      run('INSERT INTO rebookings VALUES (?, ?, ?, ?, ?)', row.id, row.ticket_id, row.from_day_id, row.to_day_id, row.rebooked_at);
    })();
    return json(201, toRebooking(row));
  },
  'POST vouchers': (_id, body) => {
    if (!onlyKeys(body!, ['code', 'percent', 'maxUses']) || typeof body!.code !== 'string' || !CODE.test(body!.code) || !int(body!.percent, 1, 100) || !int(body!.maxUses, 1)) return json(400);
    if (one('SELECT 1 FROM vouchers WHERE code = ?', body!.code)) return json(409);
    const row = { id: newId(), code: body!.code, percent: body!.percent, max_uses: body!.maxUses };
    run('INSERT INTO vouchers VALUES (?, ?, ?, ?)', row.id, row.code, row.percent, row.max_uses);
    return json(201, toVoucher(row));
  },
  'GET vouchers/:id': (id) => {
    const voucher = one('SELECT * FROM vouchers WHERE id = ?', id);
    return voucher ? json(200, toVoucher(voucher)) : json(404);
  },
  'POST vouchers/:id/redeem': (id, body) => {
    if (!onlyKeys(body!, ['orderId']) || !text(body!.orderId)) return json(400);
    const voucher = one('SELECT * FROM vouchers WHERE id = ?', id);
    const order = one('SELECT * FROM orders WHERE id = ?', body!.orderId);
    if (!voucher || !order) return json(404);
    if (toVoucher(voucher).remainingUses < 1 || order.voucher_id) return json(409);
    run('UPDATE orders SET voucher_id = ? WHERE id = ?', voucher.id, order.id);
    return json(200, toOrder({ ...order, voucher_id: voucher.id }));
  },
  'POST volunteers': (_id, body) => {
    if (!onlyKeys(body!, ['name', 'email']) || !text(body!.name) || typeof body!.email !== 'string' || !EMAIL.test(body!.email)) return json(400);
    if (one('SELECT 1 FROM volunteers WHERE email = ?', body!.email)) return json(409);
    const row = { id: newId(), name: body!.name, email: body!.email };
    run('INSERT INTO volunteers VALUES (?, ?, ?)', row.id, row.name, row.email);
    return json(201, row);
  },
  'GET volunteers/:id': (id) => {
    const volunteer = one('SELECT * FROM volunteers WHERE id = ?', id);
    return volunteer ? json(200, volunteer) : json(404);
  },
  'GET volunteers/:id/shifts': (id) => {
    if (!one('SELECT 1 FROM volunteers WHERE id = ?', id)) return json(404);
    return json(200, all('SELECT s.* FROM shifts s JOIN assignments a ON a.shift_id = s.id WHERE a.volunteer_id = ?', id).map(toShift));
  },
  'POST shifts': (_id, body) => {
    if (!onlyKeys(body!, ['stageId', 'day', 'needed']) || !text(body!.stageId) || !int(body!.day, 1, 3) || !int(body!.needed, 1, 20)) return json(400);
    if (!one('SELECT 1 FROM stages WHERE id = ?', body!.stageId)) return json(404);
    const row = { id: newId(), stage_id: body!.stageId, day: body!.day, needed: body!.needed };
    run('INSERT INTO shifts VALUES (?, ?, ?, ?)', row.id, row.stage_id, row.day, row.needed);
    return json(201, toShift(row));
  },
  'GET shifts/:id': (id) => {
    const shift = one('SELECT * FROM shifts WHERE id = ?', id);
    return shift ? json(200, toShift(shift)) : json(404);
  },
  'POST shifts/:id/assign': (id, body) => {
    if (!onlyKeys(body!, ['volunteerId']) || !text(body!.volunteerId)) return json(400);
    const shift = one('SELECT * FROM shifts WHERE id = ?', id);
    if (!shift || !one('SELECT 1 FROM volunteers WHERE id = ?', body!.volunteerId)) return json(404);
    if (one('SELECT 1 FROM assignments WHERE shift_id = ? AND volunteer_id = ?', id, body!.volunteerId) || toShift(shift).open < 1) return json(409);
    run('INSERT INTO assignments VALUES (?, ?)', id, body!.volunteerId);
    return json(200, toShift(shift));
  },
  'POST reviews': (_id, body) => {
    if (!onlyKeys(body!, ['performanceId', 'attendeeId', 'rating', 'comment']) || !text(body!.performanceId) || !text(body!.attendeeId) || !int(body!.rating, 1, 5) || typeof body!.comment !== 'string' || body!.comment.length > 280) return json(400);
    const performance = one('SELECT * FROM performances WHERE id = ?', body!.performanceId);
    if (!performance || !one('SELECT 1 FROM attendees WHERE id = ?', body!.attendeeId)) return json(404);
    if (performance.status === 'cancelled' || one('SELECT 1 FROM reviews WHERE performance_id = ? AND attendee_id = ?', performance.id, body!.attendeeId)) return json(409);
    const row = { id: newId(), performance_id: performance.id, attendee_id: body!.attendeeId, rating: body!.rating, comment: body!.comment };
    run('INSERT INTO reviews VALUES (?, ?, ?, ?, ?)', row.id, row.performance_id, row.attendee_id, row.rating, row.comment);
    return json(201, toReview(row));
  },
  'GET reviews/:id': (id) => {
    const review = one('SELECT * FROM reviews WHERE id = ?', id);
    return review ? json(200, toReview(review)) : json(404);
  },
  'DELETE reviews/:id': (id) => {
    if (!one('SELECT 1 FROM reviews WHERE id = ?', id)) return json(404);
    run('DELETE FROM reviews WHERE id = ?', id);
    return json(204);
  },
};

async function readBody(request: Request): Promise<Row | null | undefined> {
  const raw = await request.text();
  if (raw.trim() === '') return undefined;
  try { return JSON.parse(raw); } catch { return null; }
}

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: '127.0.0.1',
  async fetch(request) {
    const [area, id, sub] = new URL(request.url).pathname.split('/').filter(Boolean);
    const body = request.method === 'POST' ? await readBody(request) : null;
    const key = `${request.method} ${[area, id ? ':id' : undefined, sub].filter(Boolean).join('/')}`;
    const handler = routes[key];
    return handler ? handler(id, body) : json(404);
  },
});
