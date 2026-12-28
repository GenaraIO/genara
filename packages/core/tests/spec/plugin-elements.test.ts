import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-plugin-elements-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');
process.env.GENARA_REGISTRY_URL = 'https://registry.test';

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('../modeling/api-call');
const { setRegistryFetch } = await import('../../src/plugins/registry');

type Element = { type: string; id: string; config?: unknown };
type Installation = { pluginPath: string; appliesTo: Element[]; alsoEnabled?: string[] };

const runtime = { runtime: { language: 'typescript' } };
const CATALOG = [
  { id: 'acme/nest', appliesTo: ['service'], contributes: runtime },
  { id: 'acme/python', appliesTo: ['service'], contributes: runtime },
  { id: 'acme/checks', appliesTo: ['service'], dependencies: { 'acme/nest': '^1.0.0' } },
  { id: 'acme/kafka', appliesTo: ['event'], contributes: { messaging: { name: 'Kafka' } } },
  { id: 'acme/nats', appliesTo: ['event'], contributes: { messaging: { name: 'NATS' } } },
].map((row) => ({ path: row.id, artifactId: row.id, version: '1.0.0', vendor: 'Acme', displayName: row.id, description: 'x', dependencies: {}, target: row.appliesTo[0] === 'service' ? 'service' : 'project', manifestVersion: 2, main: 'src/apply.ts', engines: { genara: '^2.0.0' }, ...row }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let slug = '';
let typeId = '';
const route = (path: string) => `project/${slug}/${path}`;
const install = (id: string, body: Record<string, unknown> = {}) => call('PATCH', route(`plugins/acme/${id}`), body);
const create = async (area: string, body: Record<string, unknown>): Promise<string> => {
  const made = await call('POST', route(area), body);
  if (made.status !== 201) throw new Error(JSON.stringify(made.body));
  return bodyOf<{ id: string }>(made).id;
};
const addService = (name: string) => create('services', { name });
const addEvent = (name: string) => create('events', { name, payloadDataTypeId: typeId });
const readElements = async (id: string): Promise<Element[]> => bodyOf<Installation[]>(await call('GET', route('plugins'))).find((row) => row.pluginPath === `acme/${id}`)!.appliesTo;
const ofType = (type: string, ...ids: string[]): Element[] => ids.sort().map((id) => ({ type, id }));

beforeAll(async () => {
  await prepareData();
  setRegistryFetch(async (input) => {
    if (input.endsWith('/catalog')) return json(CATALOG);
    const manifest = CATALOG.find(({ id, version }) => input.endsWith(`/artifacts/${id}/${version}`));
    return manifest ? json({ packageVersion: 1, manifest, bundle: { formatVersion: 1, entry: 'a.js', files: {} } }) : json({ code: 'nope' }, 404);
  });
});
afterAll(() => setRegistryFetch(null));
beforeEach(async () => {
  slug = (await createTestProject(`Elements ${crypto.randomUUID().slice(0, 8)}`)).slug;
  typeId = await create('data-types', { name: 'Payload', fields: [{ name: 'id', type: 'string', isRequired: true, isArray: false }] });
});

describe('the elements a plugin applies to', () => {
  it('are all of its types without a list, exactly the named ones with it, and none for an empty list', async () => {
    const [orders, billing] = [await addService('orders'), await addService('billing')];
    expect(bodyOf<Installation>(await install('nest')).appliesTo).toEqual(ofType('service', orders, billing));
    expect(bodyOf<Installation>(await install('nest', { appliesTo: ofType('service', orders) })).appliesTo).toEqual(ofType('service', orders));
    expect(bodyOf<Installation>(await install('nest', { appliesTo: [] })).appliesTo).toEqual([]);
    expect(await readElements('nest')).toEqual([]);
  });

  it('keep their settings when a list leaves them out, and lose them for {}', async () => {
    const [orders, billing] = [await addService('orders'), await addService('billing')];
    const config = { options: {}, rules: {} };
    await call('PATCH', route('plugins/acme/nest'), { appliesTo: [{ type: 'service', id: orders, config }] });
    expect(bodyOf<Installation>(await install('nest', { appliesTo: ofType('service', orders, billing) })).appliesTo.find(({ id }) => id === orders)?.config).toEqual(config);
    expect(bodyOf<Installation>(await install('nest', { appliesTo: [{ type: 'service', id: orders, config: {} }] })).appliesTo).toEqual(ofType('service', orders));
  });

  it('are refused where the type, the id or the place does not fit', async () => {
    const placed = await addEvent('OrderPlaced');
    await install('kafka');
    expect((await install('nest', { appliesTo: ofType('event', placed) })).body).toMatchObject({ code: 'ERR_PLUGIN_ELEMENT_TYPE_INVALID' });
    expect((await install('nest', { appliesTo: ofType('service', 'gone') })).body).toMatchObject({ code: 'ERR_PLUGIN_ELEMENT_NOT_FOUND' });
    const taken = await install('nats', { appliesTo: ofType('event', placed) });
    expect([taken.status, taken.body]).toMatchObject([409, { code: 'ERR_PLUGIN_ELEMENT_TAKEN', params: { takenBy: 'acme/kafka' } }]);
  });

  it('leave an event to the broker it has, so two brokers share a project', async () => {
    const placed = await addEvent('OrderPlaced');
    await install('kafka');
    expect(bodyOf<Installation>(await install('nats')).appliesTo).toEqual([]);
    const paid = await addEvent('InvoicePaid');
    expect([await readElements('kafka'), await readElements('nats')]).toEqual([ofType('event', placed, paid), []]);
  });

  it('follow the framework a plugin depends on, for what is there and for what is new', async () => {
    const [orders, billing] = [await addService('orders'), await addService('billing')];
    await install('python', { appliesTo: ofType('service', billing) });
    const checks = bodyOf<Installation>(await install('checks'));
    expect([checks.alsoEnabled, checks.appliesTo]).toEqual([['acme/nest'], ofType('service', orders)]);
    expect(await readElements('nest')).toEqual(ofType('service', orders));

    // Both frameworks have only some of the services, so the new one waits for a choice.
    await addService('reports');
    expect(await readElements('checks')).toEqual(ofType('service', orders));

    await call('DELETE', route('plugins/acme/python'));
    await call('DELETE', route(`services/${billing}`));
  });

  it('come with a new service where one framework has all others, for its companions too', async () => {
    const orders = await addService('orders');
    await install('checks');
    const billing = await addService('billing');
    expect([await readElements('nest'), await readElements('checks')]).toEqual([ofType('service', orders, billing), ofType('service', orders, billing)]);
    expect((await call('DELETE', route(`services/${orders}`))).status).toBeLessThan(300);
    expect([await readElements('nest'), await readElements('checks')]).toEqual([ofType('service', billing), ofType('service', billing)]);
  });
});
