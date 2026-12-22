import { afterEach, expect, test } from 'bun:test';
import { run } from '../src/program.js';
import { setTransport, type ApiRequest } from '../src/transport.js';

afterEach(() => setTransport(undefined));

test('databases link and external-tools link take --service like the endpoints commands (benchmark: the agent guessed --service)', async () => {
  const seen: ApiRequest[] = [];
  setTransport(async (request) => {
    seen.push(request);
    return null;
  });
  const log = console.log;
  console.log = () => undefined;
  try {
    await run(['model', 'databases', 'link', 'db', '--project', 'p', '--service', 'app', '--access', 'readwrite']);
    await run(['model', 'external-tools', 'link', 'tool', '--project', 'p', '--service=app']);
  } finally {
    console.log = log;
  }
  expect(seen).toEqual([
    { method: 'POST', path: '/project-service/p/databases/db/links', body: { serviceId: 'app', access: 'readwrite' } },
    { method: 'POST', path: '/project-service/p/external-tools/tool/links', body: { serviceId: 'app', endpointKey: undefined } },
  ]);
});
