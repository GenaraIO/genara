import { afterEach, expect, test } from 'bun:test';
import { run } from '../src/program.js';
import { setTransport, type ApiRequest } from '../src/transport.js';

afterEach(() => setTransport(undefined));

const record = async (argvs: string[][]): Promise<ApiRequest[]> => {
  const seen: ApiRequest[] = [];
  setTransport(async (request) => {
    seen.push(request);
    return null;
  });
  const log = console.log;
  console.log = () => undefined;
  try {
    for (const argv of argvs) await run(argv);
  } finally {
    console.log = log;
  }
  return seen;
};

test('service and database are --service and --database on every command (benchmark: the agent guessed --service)', async () => {
  const seen = await record([
    ['model', 'databases', 'link', 'db', '--project', 'p', '--service', 'app', '--access', 'readwrite'],
    ['model', 'external-tools', 'link', 'tool', '--project', 'p', '--service=app'],
    ['model', 'collections', 'create', '--project', 'p', '--database', 'docs', '--name', 'notes', '--fields', '[]', '--indexes', '[]'],
    ['model', 'variables', 'create', '--project', 'p', '--key', 'PORT', '--services', 'app', 'web'],
  ]);
  expect(seen.map((request) => request.body)).toEqual([
    { serviceId: 'app', access: 'readwrite' },
    { serviceId: 'app', endpointKey: undefined },
    expect.objectContaining({ databaseId: 'docs', name: 'notes' }),
    expect.objectContaining({ key: 'PORT', serviceIds: ['app', 'web'] }),
  ]);
});

test('the spellings before commander 0.15.0 still work, unlisted in help', async () => {
  const seen = await record([
    ['model', 'databases', 'link', 'db', '--project', 'p', '--service-id', 'app'],
    ['model', 'tables', 'create', '--project', 'p', '--database-id=lib', '--name', 'books', '--columns', '{"id":"c1","name":"id","type":"uuid","primaryKey":true}'],
    ['model', 'plugins', 'update', 'genara/prisma', '--project', 'p', '--service-ids', 'app', '--database-ids', 'lib'],
  ]);
  expect(seen.map((request) => request.body)).toEqual([
    { serviceId: 'app', access: undefined },
    expect.objectContaining({ databaseId: 'lib', name: 'books' }),
    expect.objectContaining({ serviceIds: ['app'], databaseIds: ['lib'] }),
  ]);
});
