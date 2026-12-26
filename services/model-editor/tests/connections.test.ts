import { afterEach, beforeEach, expect, test } from 'bun:test';
import { run } from '../src/program';
import { setTransport, type ApiRequest } from '../src/transport';

// A service of two endpoints and a function beside a database of the same name.
const PALETTE = {
  services: [{ id: 's1', name: 'shop' }],
  endpoints: [{ id: 'e1', label: 'GET /a', detail: 'shop', serviceId: 's1' }, { id: 'e2', label: 'POST /a', detail: 'shop', serviceId: 's1' }],
  functions: [{ id: 'f1', label: 'charge', detail: 'shop', serviceId: 's1' }],
  databases: [{ id: 'd1', label: 'shop' }],
  actors: [{ id: 'w', label: 'World' }],
};

const P = '/project-service/p';
let seen: ApiRequest[] = [];
let printed = '';
const write = process.stdout.write;

beforeEach(() => {
  seen = [];
  printed = '';
  process.stdout.write = ((text: string) => ((printed += text), true)) as typeof process.stdout.write;
  setTransport(async (request) => {
    if (request.path === `${P}/flows/palette`) return PALETTE;
    if (request.method === 'GET' && request.path === `${P}/connections`) return [{ id: 'cn_1', from: { type: 'endpoint', id: 'e1' }, to: { type: 'database', id: 'd1' } }, { id: 'cn_2', from: { type: 'endpoint', id: 'other' }, to: { type: 'database', id: 'd1' } }];
    if (request.method === 'GET') return [];
    seen.push(request);
    if (request.path === `${P}/connections/set-many`) return { created: 0, changed: 0, removed: 1 };
    return { connection: { id: `cn_${seen.length}`, ...(request.body as object) }, created: seen.length > 1 };
  });
});

afterEach(() => {
  process.stdout.write = write;
});

test('--all connects everything a service has with what it uses', async () => {
  await run(['model', 'connections', 'shop', 'shop', '--all', '--project', 'p']);
  expect(seen.map((request) => (request.body as { from: { id: string } }).from.id)).toEqual(['e1', 'e2', 'f1']);
  expect(seen.every((request) => (request.body as { to: { id: string } }).to.id === 'd1')).toBe(true);
  expect(printed).toBe('connected all of shop with shop: 2 connections made, 1 there already\n');
});

test('delete --all takes only the connections of that service away', async () => {
  await run(['model', 'connections', 'delete', 'shop', 'shop', '--all', '--project', 'p']);
  expect(seen).toHaveLength(1);
  expect(seen[0]).toMatchObject({ path: `${P}/connections/set-many`, body: { set: [], remove: ['cn_1'] } });
  expect(printed).toBe('all of shop is off shop: 1 connection deleted\n');
});
