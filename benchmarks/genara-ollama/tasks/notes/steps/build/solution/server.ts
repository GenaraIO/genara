// Reference server for TASK.md: proves the acceptance check is passable. Not shown to the agents.
import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const file = (process.env.DATABASE_URL ?? 'file:./data/notes.db').replace(/^file:/, '');
mkdirSync(dirname(file), { recursive: true });
const db = new Database(file, { create: true });
db.exec('CREATE TABLE IF NOT EXISTS notes (id TEXT PRIMARY KEY, title TEXT UNIQUE, text TEXT, createdAt TEXT, archivedAt TEXT)');

type Note = { id: string; title: string; text: string | null; createdAt: string; archivedAt: string | null };
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const isBody = (body: any) =>
  body && typeof body === 'object' && Object.keys(body).every((key) => ['title', 'text'].includes(key)) &&
  typeof body.title === 'string' && body.title.length >= 1 && body.title.length <= 100 && (body.text === undefined || typeof body.text === 'string');

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: '127.0.0.1',
  async fetch(request) {
    const [area, id, sub] = new URL(request.url).pathname.split('/').filter(Boolean);
    if (area !== 'notes') return json(404);
    if (!id && request.method === 'GET') return json(200, db.query('SELECT * FROM notes').all());
    if (!id && request.method === 'POST') {
      const body = await request.json().catch(() => null);
      if (!isBody(body)) return json(400);
      if (db.query('SELECT 1 FROM notes WHERE title = ?').get(body.title)) return json(409);
      const note: Note = { id: crypto.randomUUID(), title: body.title, text: body.text ?? null, createdAt: new Date().toISOString(), archivedAt: null };
      db.query('INSERT INTO notes VALUES (?, ?, ?, ?, ?)').run(note.id, note.title, note.text, note.createdAt, null);
      return json(201, note);
    }
    const note = db.query('SELECT * FROM notes WHERE id = ?').get(id ?? '') as Note | null;
    if (!note) return json(404);
    if (!sub && request.method === 'GET') return json(200, note);
    if (!sub && request.method === 'DELETE') {
      db.query('DELETE FROM notes WHERE id = ?').run(note.id);
      return json(204);
    }
    if (sub === 'archive' && request.method === 'POST') {
      if (note.archivedAt) return json(409);
      note.archivedAt = new Date().toISOString();
      db.query('UPDATE notes SET archivedAt = ? WHERE id = ?').run(note.archivedAt, note.id);
      return json(200, note);
    }
    return json(404);
  },
});
