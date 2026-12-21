import { PassThrough } from 'node:stream';
import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findProject, formatProjectLines, linkCommand, runLink } from '../src/link';
import { readProjectState, writeProjectState } from '../../../packages/core/src/config';

const roots: string[] = [];
const env = { ...process.env };
const projects = [
  { id: 'id-1', name: 'Shop', slug: 'shop' },
  { id: 'id-2', name: 'Blog', slug: 'blog' },
];
const requests: string[] = [];
const fake = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    requests.push(`${url.pathname}${url.search}`);
    if (request.headers.get('authorization') !== 'Bearer genara_pat_test') return new Response('no', { status: 401 });
    return Response.json({ data: projects, total: projects.length, page: 1, limit: 100 });
  },
});

const signIn = (): void => {
  requests.length = 0;
  process.env.GENARA_PAT = 'genara_pat_test';
  process.env.GENARA_API_BASE = `http://127.0.0.1:${fake.port}`;
};

// A terminal that is none: both streams say so.
const makeTerminal = () => {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => undefined });
  const output = Object.assign(new PassThrough(), { isTTY: true });
  return { input, output };
};

const fresh = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'genara-cli-link-'));
  roots.push(root);
  return root;
};

afterAll(() => {
  fake.stop(true);
});

afterEach(() => {
  process.env = { ...env };
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test('links a directory to a project and its services', () => {
  const log = spyOn(console, 'log').mockImplementation(() => {});
  const root = fresh();

  linkCommand(root, 'proj-1', ['svc-1']);

  expect(readProjectState(root)).toEqual({ projectId: 'proj-1', backend: 'cloud', serviceIds: ['svc-1'] });
  log.mockRestore();
});

test('a re-link replaces the project and drops an empty service list', () => {
  const log = spyOn(console, 'log').mockImplementation(() => {});
  const root = fresh();
  linkCommand(root, 'proj-1', ['svc-1']);

  linkCommand(root, 'proj-2');

  expect(readProjectState(root)).toEqual({ projectId: 'proj-2', backend: 'cloud' });
  log.mockRestore();
});

test('a re-link keeps the format commands of the folder', () => {
  const log = spyOn(console, 'log').mockImplementation(() => {});
  const root = fresh();
  const format = [{ files: '**/*.py', command: ['ruff', 'format', '-'] }];
  writeProjectState(root, { projectId: 'proj-1', format });

  linkCommand(root, 'proj-2');

  expect(readProjectState(root)).toEqual({ projectId: 'proj-2', backend: 'cloud', format });
  log.mockRestore();
});

test('finds a project by id first, then by slug ignoring case', () => {
  expect(findProject(projects, 'id-2')?.slug).toBe('blog');
  expect(findProject(projects, 'SHOP')?.id).toBe('id-1');
  expect(findProject(projects, 'nope')).toBeUndefined();
});

test('formats one aligned line per project', () => {
  expect(formatProjectLines(projects)).toEqual(['shop  Shop  id-1', 'blog  Blog  id-2']);
});

test('leaves the name blank when it repeats the slug, and drops the column when every name does', () => {
  expect(formatProjectLines([{ id: 'id-1', name: 'shop', slug: 'shop' }, { id: 'id-2', name: 'Blog', slug: 'blog' }])).toEqual(['shop        id-1', 'blog  Blog  id-2']);
  expect(formatProjectLines([{ id: 'id-1', name: 'shop', slug: 'shop' }])).toEqual(['shop  id-1']);
});

test('lists the projects of the platform without binding anything', async () => {
  signIn();
  const root = fresh();

  const result = await runLink(root, { list: true, serviceIds: [] });

  expect(result).toEqual({ linked: false, projects });
  expect(readProjectState(root)).toBeNull();
  expect(requests[0]).toBe('/api/project-service?page=1&limit=100');
});

test('binds a slug directly, to the id the platform knows', async () => {
  signIn();
  const log = spyOn(console, 'log').mockImplementation(() => {});
  const root = fresh();

  const result = await runLink(root, { ref: 'shop', serviceIds: ['svc-1'], list: false });

  expect(result).toEqual({ linked: true, projectId: 'id-1', slug: 'shop', name: 'Shop', serviceIds: ['svc-1'] });
  expect(log).toHaveBeenCalledWith(`linked ${root} to project Shop (shop)`);
  expect(readProjectState(root)).toEqual({ projectId: 'id-1', backend: 'cloud', serviceIds: ['svc-1'] });
});

test('an unknown reference is not bound', async () => {
  signIn();
  const root = fresh();

  await expect(runLink(root, { ref: 'nope', serviceIds: [], list: false })).rejects.toMatchObject({ code: 'not_found' });
  expect(readProjectState(root)).toBeNull();
});

test('without a login a reference is bound as given', async () => {
  spyOn(console, 'log').mockImplementation(() => {});
  process.env.GENARA_CREDENTIALS_FILE = path.join(fresh(), 'none.json');
  delete process.env.GENARA_PAT;
  const root = fresh();

  const result = await runLink(root, { ref: 'id-9', serviceIds: [], list: false });

  expect(result).toMatchObject({ linked: true, projectId: 'id-9', slug: null });
  expect(console.log).toHaveBeenCalledWith(`linked ${root} to project id-9`);
});

test('listing without a login is the not-logged-in error', async () => {
  process.env.GENARA_CREDENTIALS_FILE = path.join(fresh(), 'none.json');
  delete process.env.GENARA_PAT;

  await expect(runLink(fresh(), { list: true, serviceIds: [] })).rejects.toMatchObject({ code: 'not_logged_in', exit: 3 });
});

test('picking without a login is the not-logged-in error, even without a terminal', async () => {
  process.env.GENARA_CREDENTIALS_FILE = path.join(fresh(), 'none.json');
  delete process.env.GENARA_PAT;
  const { input, output } = makeTerminal();
  input.isTTY = false;

  await expect(runLink(fresh(), { serviceIds: [], list: false }, { input, output })).rejects.toMatchObject({ code: 'not_logged_in', exit: 3 });
});

test('a rejected token on the list is the not-logged-in error', async () => {
  process.env.GENARA_PAT = 'genara_pat_wrong';
  process.env.GENARA_API_BASE = `http://127.0.0.1:${fake.port}`;

  await expect(runLink(fresh(), { list: true, serviceIds: [] })).rejects.toMatchObject({ code: 'not_logged_in' });
});

test('without a terminal and without a reference it answers with the usage error and never asks', async () => {
  signIn();
  const { input, output } = makeTerminal();
  input.isTTY = false;

  await expect(runLink(fresh(), { serviceIds: [], list: false }, { input, output })).rejects.toMatchObject({ code: 'no_terminal', exit: 2 });
  expect(requests).toEqual([]);
});

test('with a terminal it lists, lets the arrow keys choose and binds the pick', async () => {
  signIn();
  spyOn(console, 'log').mockImplementation(() => {});
  const { input, output } = makeTerminal();
  const root = fresh();

  const running = runLink(root, { serviceIds: [], list: false }, { input, output });
  await Bun.sleep(30);
  input.write('\x1b[B');
  await Bun.sleep(10);
  input.write('\r');
  const result = await running;

  expect(result).toMatchObject({ linked: true, projectId: 'id-2', slug: 'blog' });
  expect(readProjectState(root)).toEqual({ projectId: 'id-2', backend: 'cloud' });
});

test('quitting the picker binds nothing and says so', async () => {
  signIn();
  const { input, output } = makeTerminal();
  const root = fresh();

  const running = runLink(root, { serviceIds: [], list: false }, { input, output });
  await Bun.sleep(30);
  input.write('q');

  await expect(running).rejects.toMatchObject({ code: 'cancelled' });
  expect(readProjectState(root)).toBeNull();
});

test('a link of a local project keeps it local and names the platform project', () => {
  const log = spyOn(console, 'log').mockImplementation(() => {});
  const root = fresh();
  writeProjectState(root, { projectId: 'local-1', backend: 'local' });

  linkCommand(root, 'cloud-1', ['svc-1']);

  expect(readProjectState(root)).toEqual({ projectId: 'local-1', backend: 'local', cloud: { projectId: 'cloud-1' }, serviceIds: ['svc-1'] });
  log.mockRestore();
});
