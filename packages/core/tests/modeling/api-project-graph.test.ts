import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-graph-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { getDb } = await import('../../src/db');
const { buildProjectSpecificationFromDb } = await import('../../src/spec/export');
const PREDEFINED: readonly string[] = (await import('../../src/modeling/predefined')).PREDEFINED_TYPES;
const { call, bodyOf, createTestProject } = await import('./api-call');

type Row = Record<string, unknown> & { id: string };
type Graph = Record<string, Row[]> & { tags: string[]; architecture: string };

const make = async (path: string, body: Record<string, unknown>): Promise<string> => {
  const answer = await call('POST', path, body);
  expect(answer.status).toBe(201);
  return bodyOf<Row>(answer).id;
};
// What a client gets: dates are texts, and what is undefined is gone.
const readGraph = async (key: string): Promise<Graph> => {
  const answer = await call('GET', `project/${key}/graph`);
  expect(answer.status).toBe(200);
  return JSON.parse(JSON.stringify(answer.body));
};

let project: { id: string; slug: string };
let orders = '';
let list = '';
let database = '';
let role = '';

beforeAll(async () => {
  await prepareData();
  project = await createTestProject('Shop');
  await call('PATCH', `project/${project.id}`, { tags: ['web'] });
  const base = `project/${project.slug}`;
  orders = await make(`${base}/services`, { name: 'orders' });
  database = await make(`${base}/databases`, { name: 'orders-db' });
  const order = await make(`${base}/data-types`, { name: 'Order', fields: [{ name: 'id', type: 'STRING', isRequired: true, isArray: false }] });
  list = await make(`${base}/services/${orders}/endpoints`, { name: 'listOrders', method: 'GET', path: '/orders', responseDataTypes: [{ dataTypeId: order, httpStatusCode: 200, isArray: true }] });
  role = await make(`${base}/actors`, { name: 'Clerk', role: 'clerk' });
  await make(`${base}/connections`, { from: { type: 'endpoint', id: list }, to: { type: 'database', id: database }, access: 'read' });
  await make(`${base}/connections`, { from: { type: 'actor', id: role }, to: { type: 'endpoint', id: list } });
  await make(`${base}/workloads`, { name: 'backend', serviceIds: [orders] });
  await make(`${base}/flows`, { name: 'Checkout' });
  await make(`${base}/variables`, { key: 'SHOP_URL', value: 'https://shop', overrides: { [orders]: 'https://orders' } });
  await make(`${base}/variables`, { key: 'TOKEN', kind: 'secret', serviceIds: [orders] });
  // A value a column still holds although nothing may show it.
  const { id } = (await getDb().environmentVariables.findFirst({ where: { key: 'TOKEN' } }))!;
  await getDb().environmentVariables.update({ where: { id }, data: { value: 'leaked' } });
  await getDb().variableServiceAssociation.updateMany({ where: { variable_id: id }, data: { override_value: 'leaked' } });
  const now = new Date();
  await getDb().pluginInstallation.create({ data: { id: 'p-1', project_id: project.id, plugin_id: 'genara/nestjs', version: '1.0.0', config: {}, plugin_installation_element: { create: [{ element_type: 'service', element_id: orders, config: {} }] }, created_at: now, updated_at: now } });
});

describe('GET /:projectId/graph', () => {
  it('answers by id and by slug alike, with what the project itself says', async () => {
    const graph = await readGraph(project.id);
    expect(graph).toMatchObject({ id: project.id, name: 'Shop', architecture: 'microservice', tags: ['web'] });
    expect('slug' in graph).toBe(false);
    expect(await readGraph(project.slug)).toEqual(graph);
  });

  it('lists every element the specification has', async () => {
    const graph = await readGraph(project.id);
    const spec = JSON.parse(JSON.stringify(await buildProjectSpecificationFromDb(project.id))) as Record<string, Record<string, unknown>>;
    for (const kind of ['services', 'endpoints', 'dataTypes', 'functions', 'databases', 'connections', 'actors', 'workloads', 'flows', 'variables'])
      // The specification adds the predefined types, which are no rows.
      expect({ kind, ids: graph[kind]!.map((row) => row.id).sort() }).toEqual({ kind, ids: Object.keys(spec[kind] ?? {}).filter((id) => !PREDEFINED.includes(id)).sort() });
  });

  it('names both ends of a connection and leaves out what is not set', async () => {
    const { connections } = await readGraph(project.id);
    expect(connections!.map(({ from, to, access }) => ({ from, to, access }))).toEqual([
      { from: { type: 'endpoint', id: list }, to: { type: 'database', id: database }, access: 'read' },
      { from: { type: 'actor', id: role }, to: { type: 'endpoint', id: list }, access: undefined },
    ]);
    for (const row of connections!) expect('endpointKey' in (row.from as object)).toBe(false);
  });

  it('gives an actor its identity and a plugin its elements', async () => {
    const { actors, pluginInstallations } = await readGraph(project.id);
    expect(actors!.find((row) => row.id === role)).toMatchObject({ name: 'Clerk', identity: { kind: 'role', role: 'clerk' } });
    expect(pluginInstallations).toMatchObject([{ id: 'p-1', projectId: project.id, pluginId: 'genara/nestjs', appliesTo: [{ type: 'service', id: orders }] }]);
  });

  it('shows the value of a plain variable and never one of a secret', async () => {
    const graph = await readGraph(project.id);
    const pick = (key: string) => graph.variables!.find((row) => row.key === key)!;
    const readOverride = (key: string) => graph.variableServiceAssociations!.find((row) => row.variableId === pick(key).id)?.overrideValue;
    expect([pick('SHOP_URL').value, readOverride('SHOP_URL')]).toEqual(['https://shop', 'https://orders']);
    expect([pick('TOKEN').value, readOverride('TOKEN')]).toEqual([null, null]);
    expect(JSON.stringify(graph)).not.toContain('leaked');
  });

  it('knows no project that is not there or in the trash', async () => {
    expect((await call('GET', 'project/nobody/graph')).status).toBe(404);
    const gone = await createTestProject('Gone');
    await call('DELETE', `project/${gone.id}`);
    expect((await call('GET', `project/${gone.id}/graph`)).status).toBe(404);
  });
});
