import { expect, test } from 'bun:test';
import { run } from '../src/program.js';
import { setTransport, type ApiRequest } from '../src/transport.js';

test('model tables create needs no --foreign-keys: a table without them is the usual first table (benchmark)', async () => {
  const seen: ApiRequest[] = [];
  setTransport(async (request) => {
    seen.push(request);
    return null;
  });
  const log = console.log;
  console.log = () => undefined;
  try {
    await run(['model', 'tables', 'create', '--project', 'p', '--database-id', 'db', '--name', 'books', '--columns', '{"id":"c1","name":"id","type":"uuid","primaryKey":true}']);
  } finally {
    console.log = log;
    setTransport(undefined);
  }
  expect(seen).toEqual([{ method: 'POST', path: '/project-service/p/tables', body: { databaseId: 'db', name: 'books', description: undefined, columns: [{ id: 'c1', name: 'id', type: 'uuid', primaryKey: true }], foreignKeys: undefined, indexes: undefined } }]);
});
