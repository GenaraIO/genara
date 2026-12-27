import { beforeAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectionIdOf } from '@genara-io/model';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-copy-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { getDb, getHistoryDb } = await import('../../src/db');
const { buildProjectSpecificationFromDb } = await import('../../src/spec/export');
const { call, bodyOf } = await import('./api-call');

type Project = { id: string; slug: string; name: string; description: string | null; tags: string[]; architecture: string; folder: string };
type Named = { id: string; name: string };
type Spec = Record<string, Record<string, Record<string, unknown>>> & { plugins: Record<string, unknown>[] };

const make = async (path: string, body: Record<string, unknown>): Promise<string> => {
  const answer = await call('POST', path, body);
  expect(answer.status).toBe(201);
  return bodyOf<Named>(answer).id;
};
const readSpec = async (id: string): Promise<Spec> => JSON.parse(JSON.stringify(await buildProjectSpecificationFromDb(id)));
const names = (record: Record<string, Record<string, unknown>> | undefined) => Object.values(record ?? {}).map((row) => row.name).sort();
const KINDS = ['services', 'endpoints', 'dataTypes', 'events', 'cronJobs', 'functions', 'databases', 'externalTools', 'workloads', 'enums', 'ruleSets', 'flows'];

let source: Project;
let orders = '';
let flowId = '';

beforeAll(async () => {
  await prepareData();
  source = bodyOf<Project>(await call('POST', 'project', { name: 'Shop', description: 'sells', architecture: 'monolith' }));
  await call('PATCH', `project/${source.id}`, { tags: ['web', 'core'] });
  const base = `project/${source.slug}`;
  orders = await make(`${base}/services`, { name: 'orders' });
  const billing = await make(`${base}/services`, { name: 'billing' });
  const status = await make(`${base}/enums`, { name: 'OrderStatus', kind: 'string', members: [{ name: 'OPEN', value: 'open' }] });
  await make(`${base}/rule-sets`, { name: 'Mail', fieldType: 'STRING', suggestFor: ['email'], constraints: { maxLength: 200 } });
  const order = await make(`${base}/data-types`, { name: 'Order', fields: [{ name: 'id', type: 'STRING', isRequired: true, isArray: false }, { name: 'status', type: 'STRING', isRequired: true, isArray: false, enumId: status }] });
  const list = await make(`${base}/services/${orders}/endpoints`, { name: 'listOrders', method: 'GET', path: '/orders', responseDataTypes: [{ dataTypeId: order, httpStatusCode: 200, isArray: true }] });
  const pay = await make(`${base}/services/${billing}/endpoints`, { name: 'pay', method: 'POST', path: '/pay', bodyDatatypeId: order });
  await make(`${base}/connections`, { from: { type: 'endpoint', id: list }, to: { type: 'endpoint', id: pay } });
  await make(`${base}/workloads`, { name: 'backend', serviceIds: [orders, billing] });
  flowId = await make(`${base}/flows`, { name: 'Checkout' });
  await call('POST', `${base}/flows/${flowId}/connections`, { from: { type: 'endpoint', id: list }, to: { type: 'endpoint', id: pay } });
  await make(`${base}/variables`, { key: 'STRIPE_URL', value: 'https://stripe', overrides: { [billing]: 'https://billing' } });
  await getDb().pluginInstallation.create({ data: { id: 'copied-plugin', project_id: source.id, plugin_id: 'genara/nestjs', version: '1.0.0', config: {}, service_config: { [orders]: { health: true } }, plugin_installation_service: { create: [{ service_id: orders }] }, created_at: new Date(), updated_at: new Date() } });
});

describe('a copy of a project', () => {
  it('has everything of the first one under ids of its own, in a folder of its own', async () => {
    const answer = await call('POST', `project/${source.id}/duplicate`, {});
    expect(answer.status).toBe(201);
    const copy = bodyOf<Project>(answer);
    expect(copy).toMatchObject({ name: 'Shop Copy', slug: 'shop-copy', description: 'sells', architecture: 'monolith' });
    expect([...copy.tags].sort()).toEqual(['core', 'web']);
    expect(existsSync(join(dir, 'projects', 'shop-copy', '.genara', 'project.json'))).toBe(true);

    const [before, after] = [await readSpec(source.id), await readSpec(copy.id)];
    for (const kind of KINDS) expect(names(after[kind])).toEqual(names(before[kind]));
    // No id of the first project is left anywhere in the copy.
    const old = [source.id, ...KINDS.flatMap((kind) => Object.values(before[kind] ?? {}).filter((row) => row.isPredefined !== true).map((row) => String(row.id)))];
    const text = JSON.stringify(after);
    expect(old.filter((id) => text.includes(id))).toEqual([]);

    const endpoints = Object.values(after.endpoints!) as Named[];
    const [list, pay] = ['listOrders', 'pay'].map((name) => endpoints.find((row) => row.name === name)!.id);
    const id = connectionIdOf({ type: 'endpoint', id: list! }, { type: 'endpoint', id: pay! });
    expect(Object.keys(after.connections!)).toContain(id);
    const [flow] = Object.values(after.flows!) as { edges: Record<string, { connectionId: string }> }[];
    expect(Object.values(flow!.edges).map((edge) => edge.connectionId)).toEqual([id]);
    const copiedOrders = (Object.values(after.services!) as Named[]).find((row) => row.name === 'orders')!.id;
    expect(after.plugins).toMatchObject([{ id: 'genara/nestjs', serviceIds: [copiedOrders], serviceConfiguration: { [copiedOrders]: { health: true } } }]);
    // The history of an element comes along and names the copy, never the source.
    const history = await getHistoryDb().entityVersion.findMany({ where: { project_id: copy.id } });
    expect(history.some((row) => row.entity_type === 'SERVICE' && row.entity_id === copiedOrders && row.action === 'CREATED')).toBe(true);
    expect(old.filter((oldId) => JSON.stringify(history).includes(oldId))).toEqual([]);
    expect(names(before.services)).toEqual(['billing', 'orders']);
  });

  it('leaves out what the person does not want, and keeps the names of the variables without their values', async () => {
    const bare = bodyOf<Project>(await call('POST', `project/${source.id}/duplicate`, { name: 'Bare', slug: 'bare', flows: false, variables: 'none' }));
    const spec = await readSpec(bare.id);
    expect(bare).toMatchObject({ name: 'Bare', slug: 'bare' });
    expect(Object.keys(spec.flows ?? {})).toEqual([]);
    expect(await getDb().environmentVariables.count({ where: { project_id: bare.id } })).toBe(0);

    const keys = bodyOf<Project>(await call('POST', `project/${source.id}/duplicate`, { variables: 'keys' }));
    expect(keys.slug).toBe('shop-copy-2');
    const [variable] = bodyOf<{ key: string; value: string | null }[]>(await call('GET', `project/${keys.id}/variables`));
    expect(variable).toMatchObject({ key: 'STRIPE_URL' });
    expect(JSON.stringify(variable)).not.toContain('https://');
  });

  it('refuses a taken slug and an unknown project, and nothing is left behind', async () => {
    const before = await getDb().project.count();
    expect((await call('POST', `project/${source.id}/duplicate`, { slug: 'shop' })).body).toMatchObject({ details: [{ field: 'slug', code: 'ERR_ALREADY_IN_USE' }] });
    expect((await call('POST', `project/${source.id}/duplicate`, { variables: 'some' })).status).toBe(400);
    expect((await call('POST', 'project/none/duplicate', {})).status).toBe(404);
    expect(await getDb().project.count()).toBe(before);
  });
});

describe('the short name of a project', () => {
  it('is free for the project that has it and for nobody else', async () => {
    const other = bodyOf<Project>(await call('POST', 'project', { name: 'Other' }));
    const available = async (id: string, slug: string) => (await call('GET', `project/${id}/slug-availability`, {}, `slug=${slug}`)).body;
    expect(await available(other.id, 'shop')).toEqual({ available: false });
    expect(await available(source.id, 'shop')).toEqual({ available: true });
    expect(await available(other.id, 'never-used')).toEqual({ available: true });
  });
});

describe('deleting a service', () => {
  it('takes it out of the plugins that name it, and a plugin left without one goes with it', async () => {
    const project = bodyOf<Project>(await call('POST', 'project', { name: 'Scoped' }));
    const only = await make(`project/${project.id}/services`, { name: 'only' });
    const second = await make(`project/${project.id}/services`, { name: 'second' });
    const install = (id: string, services: string[]) => getDb().pluginInstallation.create({ data: { id, project_id: project.id, plugin_id: `genara/${id}`, version: '1.0.0', config: {}, plugin_installation_service: { create: services.map((service_id) => ({ service_id })) }, created_at: new Date(), updated_at: new Date() } });
    await install('one', [only]);
    await install('both', [only, second]);
    await install('every', []);
    expect((await call('DELETE', `project/${project.id}/services/${only}`)).status).toBe(200);
    const rows = await getDb().pluginInstallation.findMany({ where: { project_id: project.id }, include: { plugin_installation_service: true }, orderBy: { id: 'asc' } });
    expect(rows.map((row) => [row.id, row.plugin_installation_service.map((scope) => scope.service_id)])).toEqual([['both', [second]], ['every', []]]);
  });
});
