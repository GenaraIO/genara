import { afterEach, expect, test } from 'bun:test';
import { run } from '../src/program.js';
import { explainMissingService } from '../src/setup.js';
import { setTransport, type ApiRequest } from '../src/transport.js';

afterEach(() => setTransport(undefined));

const answering = (answer: () => Promise<unknown>, seen: ApiRequest[] = []) =>
  setTransport(async (request) => {
    seen.push(request);
    return answer();
  });

test('endpoints list without --service names the services of the project instead of only refusing (benchmark)', async () => {
  const seen: ApiRequest[] = [];
  answering(async () => [{ id: 's1', name: 'app' }, { id: 's2', name: 'billing' }], seen);
  const write = process.stderr.write;
  let printed = '';
  process.stderr.write = ((text: string) => {
    printed += text;
    return true;
  }) as typeof process.stderr.write;
  try {
    await run(['model', 'endpoints', 'list', '--project', 'library']);
  } finally {
    process.stderr.write = write;
  }
  expect(process.exitCode).toBe(2);
  process.exitCode = 0;
  expect(seen).toEqual([{ method: 'GET', path: '/project-service/library/services' }]);
  expect(printed).toContain('required option --service not given');
  expect(printed).toContain('The services of this project: app, billing. Name one: --service app.');
});

test('a paged answer, a project without services, a failed list and no project each give a hint', async () => {
  answering(async () => ({ data: [{ name: 'orders' }], total: 1, page: 1, limit: 50 }));
  expect((await explainMissingService('p')).hint).toBe('The services of this project: orders. Name one: --service orders.');
  answering(async () => []);
  expect((await explainMissingService('p')).hint).toBe('This project has no services yet: `genara model services create --name orders` makes one.');
  answering(async () => Promise.reject(new Error('down')));
  const failed = await explainMissingService('p');
  expect(failed).toMatchObject({ code: 'missing_value', message: 'required option --service not given', hint: 'Name the service with --service <name>; `genara model services list` shows them.' });
  expect((await explainMissingService(undefined)).hint).toBe(failed.hint);
});
