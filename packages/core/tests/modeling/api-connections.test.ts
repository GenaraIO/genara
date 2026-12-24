import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { connectionIdOf } from '@genara-io/model';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-connections-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Ref = { type: string; id: string; label?: string; missing?: boolean };
type Connection = { id: string; from: Ref; to: Ref; access?: string; flows: { id: string; name: string }[] };
type Flow = { id: string; name: string; version: number; nodes: { key: string; ref: Ref; position: { x: number; y: number } }[]; edges: { key: string; connectionId: string; fromNode: string; toNode: string }[] };
type Actor = { id: string; name: string; identity: { kind: string; role?: string }; builtIn: boolean };
type Workload = { id: string; name: string; serviceIds: string[] };
type Check = { canDelete: boolean; planHash: string; references: { type: string; items: { id: string; label: string }[] }[] };
type Bulk = { created: number; existing: number; removed: number; connections: Connection[] };

let projectId = '';
let slug = '';
let api = '';
let web = '';
let signup = '';
let me = '';
let page = '';
let sync = '';
let databaseId = '';

const ep = (id: string) => ({ type: 'endpoint', id });
const fn = (id: string) => ({ type: 'function', id });
const connect = (from: Ref, to: Ref, extra: Record<string, unknown> = {}) => call('POST', `project/${slug}/connections`, { from, to, ...extra });
const createFlow = async (name: string) => bodyOf<Flow>(await call('POST', `project/${slug}/flows`, { name }));
const readFlow = async (id: string) => bodyOf<Flow>(await call('GET', `project/${slug}/flows/${id}`));
const restore = (type: string, id: string, version: number) => call('POST', `history/${projectId}/history/${type}/${id}/restore`, { version });

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Graph');
  projectId = project.id;
  slug = project.slug;
  api = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'api' })).id;
  web = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'web' })).id;
  const endpoint = async (service: string, name: string, method: string, path: string) => bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${service}/endpoints`, { name, method, path })).id;
  signup = await endpoint(api, 'signup', 'POST', '/signup');
  me = await endpoint(api, 'me', 'GET', '/me');
  page = await endpoint(web, 'page', 'GET', '/');
  sync = bodyOf<{ id: string }>(await call('POST', `project/${slug}/functions`, { name: 'Sync', serviceId: api })).id;
  databaseId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/databases`, { name: 'main', kind: 'relational' })).id;
});

describe('connections', () => {
  it('creates a connection once, with the id its two ends derive, and raises the access of a database connection', async () => {
    const made = await connect(ep(page), ep(me));
    expect(made.status).toBe(201);
    const { connection } = bodyOf<{ connection: Connection }>(made);
    expect(connection.id).toBe(connectionIdOf({ type: 'endpoint', id: page }, { type: 'endpoint', id: me }));
    expect(connection).toMatchObject({ from: { type: 'endpoint', label: 'GET /' }, to: { label: 'GET /me' }, flows: [] });
    const again = await connect(ep(page), ep(me));
    expect(again.status).toBe(200);
    expect(bodyOf<{ created: boolean }>(again).created).toBe(false);

    const read = bodyOf<{ connection: Connection }>(await connect(fn(sync), { type: 'database', id: databaseId }, { access: 'read' })).connection;
    expect(read.access).toBe('read');
    // The higher level wins, a lower one changes nothing.
    expect(bodyOf<{ connection: Connection }>(await connect(fn(sync), { type: 'database', id: databaseId }, { access: 'readwrite' })).connection.access).toBe('readwrite');
    expect(bodyOf<{ connection: Connection }>(await connect(fn(sync), { type: 'database', id: databaseId }, { access: 'read' })).connection.access).toBe('readwrite');
    const database = bodyOf<{ access: { serviceId: string; level: string; flows: unknown[] }[] }>(await call('GET', `project/${slug}/databases/${databaseId}`));
    expect(database.access).toEqual([{ serviceId: api, level: 'readwrite', flows: [] }]);
  });

  it('turns a one-way pair given the wrong way round, and refuses a pair no direction allows, a missing end and access off a database', async () => {
    const turned = bodyOf<{ connection: Connection }>(await connect({ type: 'database', id: databaseId }, ep(signup))).connection;
    expect([turned.from.type, turned.to.type]).toEqual(['endpoint', 'database']);
    expect((await connect({ type: 'database', id: databaseId }, { type: 'database', id: databaseId })).body).toMatchObject({ code: 'ERR_CONNECTION_PAIR_NOT_ALLOWED' });
    expect((await connect(ep(page), ep('missing'))).body).toMatchObject({ code: 'ERR_CONNECTION_END_NOT_FOUND' });
    expect((await connect(ep(page), ep(signup), { access: 'read' })).body).toMatchObject({ code: 'ERR_CONNECTION_ACCESS_ONLY_DATABASE' });
    expect((await connect({ type: 'service', id: api } as Ref, ep(signup))).status).toBe(400);
  });

  it('saves many changes at once: makes, sets the access also down, deletes, and keeps a changed one in its flows', async () => {
    const setMany = (body: Record<string, unknown>, query = '') => call('POST', `project/${slug}/connections/set-many`, body, query);
    const database = { type: 'database', id: databaseId };
    const drawnFlow = await createFlow('Many');
    const drawn = bodyOf<{ connection: Connection }>(await connect(fn(sync), database, { access: 'readwrite', flowId: drawnFlow.id })).connection;
    const gone = bodyOf<{ connection: Connection }>(await connect(ep(page), fn(sync))).connection;

    // Nothing is written when one pair is refused.
    const refused = await setMany({ set: [{ from: ep(me), to: ep(signup) }, { from: database, to: database }], remove: [gone.id] });
    expect(refused.body).toMatchObject({ code: 'ERR_CONNECTION_PAIR_NOT_ALLOWED' });
    expect((await call('GET', `project/${slug}/connections/${gone.id}`)).status).toBe(200);
    expect((await setMany({ set: [{ from: ep(page), to: fn(sync) }], remove: [gone.id] })).body).toMatchObject({ code: 'ERR_CONNECTION_SET_AND_REMOVED' });

    const saved = await setMany({ set: [{ from: ep(me), to: ep(signup) }, { from: fn(sync), to: database, access: 'read' }], remove: [gone.id, 'cn_gone'] });
    expect(saved.body).toEqual({ created: 1, changed: 1, removed: 1 });
    const lowered = bodyOf<Connection>(await call('GET', `project/${slug}/connections/${drawn.id}`));
    expect([lowered.access, lowered.flows.map((flow) => flow.id)]).toEqual(['read', [drawnFlow.id]]);
    expect((await setMany({ set: [{ from: fn(sync), to: database, access: 'read' }] })).body).toEqual({ created: 0, changed: 0, removed: 0 });

    // A flow still draws it: the answer carries the plan, and with the plan the save goes through.
    const blocked = await setMany({ set: [], remove: [drawn.id] });
    expect(blocked).toMatchObject({ status: 409, body: { code: 'ERR_CONNECTION_IN_FLOWS' } });
    const { planHash } = bodyOf<{ params: { planHash: string } }>(blocked).params;
    expect((await setMany({ remove: [drawn.id] }, `cascade=true&plan=${planHash}`)).body).toMatchObject({ removed: 1 });
    expect((await readFlow(drawnFlow.id)).edges).toEqual([]);
    await call('DELETE', `project/${slug}/flows/${drawnFlow.id}`);
    await setMany({ set: [{ from: fn(sync), to: database }], remove: [connectionIdOf({ type: 'endpoint', id: me }, { type: 'endpoint', id: signup })] });
  });

  it('lists the connections of an element, of a flow and those no flow draws', async () => {
    const flow = await createFlow('Signup');
    await connect(ep(page), ep(signup), { flowId: flow.id });
    const of = bodyOf<Connection[]>(await call('GET', `project/${slug}/connections`, {}, `of=${signup}`));
    expect(of.every((row) => row.from.id === signup || row.to.id === signup)).toBe(true);
    const drawn = bodyOf<Connection[]>(await call('GET', `project/${slug}/connections`, {}, `flow=${flow.id}`));
    expect(drawn.map((row) => [row.from.id, row.to.id])).toEqual([[page, signup]]);
    const unflowed = bodyOf<Connection[]>(await call('GET', `project/${slug}/connections`, {}, 'unflowed=true'));
    expect(unflowed.some((row) => row.to.id === signup && row.from.id === page)).toBe(false);
    expect(unflowed.some((row) => row.to.id === me)).toBe(true);
  });

  it('grants and revokes everything a caller may reach on a service, endpoints and functions as they are now', async () => {
    const world = bodyOf<Actor[]>(await call('GET', `project/${slug}/actors`)).find((actor) => actor.identity.kind === 'public')!;
    const granted = bodyOf<Bulk>(await call('POST', `project/${slug}/connections/grant-all`, { from: { type: 'actor', id: world.id }, serviceId: api }));
    expect(granted.created).toBe(3);
    expect(granted.connections.map((row) => row.to.label).sort()).toEqual(['GET /me', 'POST /signup', 'Sync']);
    expect(bodyOf<Bulk>(await call('POST', `project/${slug}/connections/grant-all`, { from: { type: 'actor', id: world.id }, serviceId: api })).existing).toBe(3);
    const nothing = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'empty' }));
    expect((await call('POST', `project/${slug}/connections/grant-all`, { from: ep(page), serviceId: nothing.id })).body).toMatchObject({ code: 'ERR_SERVICE_HAS_NO_RECEIVER' });

    const flow = await createFlow('Public');
    await call('POST', `project/${slug}/flows/${flow.id}/connections`, { from: { type: 'actor', id: world.id }, to: ep(me) });
    const blocked = await call('POST', `project/${slug}/connections/revoke-all`, { from: { type: 'actor', id: world.id }, serviceId: api });
    expect(blocked.status).toBe(409);
    const check = bodyOf<{ code: string; params: { planHash: string; references: Check['references'] } }>(blocked);
    expect(check.code).toBe('ERR_CONNECTION_IN_FLOWS');
    expect(check.params.references[0]!.items.map((item) => item.label)).toEqual(['Public']);
    const revoked = bodyOf<Bulk>(await call('POST', `project/${slug}/connections/revoke-all`, { from: { type: 'actor', id: world.id }, serviceId: api }, `cascade=true&plan=${check.params.planHash}`));
    expect(revoked.removed).toBe(3);
    expect((await readFlow(flow.id)).edges).toEqual([]);
  });

  it('deletes one connection only with the flows that draw it named and confirmed', async () => {
    const flow = await createFlow('Delete');
    const { connection } = bodyOf<{ connection: Connection }>(await connect(fn(sync), ep(page), { flowId: flow.id }));
    const check = bodyOf<Check>(await call('GET', `project/${slug}/connections/${connection.id}/can-delete`));
    expect(check.references.map((group) => group.items.map((item) => item.label))).toEqual([['Delete']]);
    expect((await call('DELETE', `project/${slug}/connections/${connection.id}`)).status).toBe(409);
    expect((await call('DELETE', `project/${slug}/connections/${connection.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect((await call('GET', `project/${slug}/connections/${connection.id}`)).status).toBe(404);
    expect((await readFlow(flow.id)).nodes).toEqual([]);
    expect((await restore('CONNECTION', connection.id, 1)).status).toBe(200);
    expect((await call('GET', `project/${slug}/connections/${connection.id}`)).status).toBe(200);
  });

  it('derives the service dependencies from the connections between two services', async () => {
    const dependencies = bodyOf<{ fromServiceId: string; toServiceId: string; connections: number }[]>(await call('GET', `project/${slug}/connections/service-dependencies`));
    expect(dependencies.find((entry) => entry.fromServiceId === web && entry.toServiceId === api)?.connections).toBeGreaterThan(0);
  });
});

describe('flows', () => {
  it('draws a connection on a flow, merging each end into the one node of its element, and takes it out again', async () => {
    const flow = await createFlow('Chain');
    await connect(ep(page), ep(signup));
    await connect(ep(signup), fn(sync));
    await call('POST', `project/${slug}/flows/${flow.id}/connections`, { from: ep(page), to: ep(signup) });
    const drawn = bodyOf<{ added: number; flow: Flow }>(await call('POST', `project/${slug}/flows/${flow.id}/connections`, { from: ep(signup), to: fn(sync) }));
    expect(drawn.added).toBe(1);
    // A → B and B → C read as A → B → C: three nodes, B shared.
    expect(drawn.flow.nodes.map((node) => node.ref.label).sort()).toEqual(['GET /', 'POST /signup', 'Sync']);
    expect(drawn.flow.nodes.every((node) => Number.isFinite(node.position.x))).toBe(true);
    expect((await call('POST', `project/${slug}/flows/${flow.id}/connections`, { from: ep(me), to: ep(page) })).body).toMatchObject({ code: 'ERR_CONNECTION_NOT_FOUND' });
    const id = connectionIdOf({ type: 'endpoint', id: page }, { type: 'endpoint', id: signup });
    const removed = bodyOf<Flow>(await call('DELETE', `project/${slug}/flows/${flow.id}/connections/${id}`));
    expect(removed.edges.map((edge) => edge.connectionId)).toEqual([connectionIdOf({ type: 'endpoint', id: signup }, { type: 'function', id: sync })]);
    expect(removed.nodes).toHaveLength(2);
    // The access stays: removing an edge only hides the connection on this flow.
    expect((await call('GET', `project/${slug}/connections/${id}`)).status).toBe(200);
  });

  it('saves a canvas, creating the connections its edges stand for, and refuses a stale version, a wrong direction and a missing element', async () => {
    const flow = await createFlow('Canvas');
    const nodes = { a: { ref: ep(me), position: { x: 0, y: 0 } }, b: { ref: { type: 'database', id: databaseId } } };
    const saved = await call('PUT', `project/${slug}/flows/${flow.id}/canvas`, { nodes, edges: { e: { fromNode: 'a', toNode: 'b' } }, version: 0 });
    expect(saved.body).toEqual({ success: true, version: 1, createdConnections: 1 });
    const canvas = bodyOf<{ nodes: Record<string, { position: unknown }>; edges: Record<string, { connectionId: string }> }>(await call('GET', `project/${slug}/flows/${flow.id}/canvas`));
    expect(canvas.edges.e!.connectionId).toBe(connectionIdOf({ type: 'endpoint', id: me }, { type: 'database', id: databaseId }));
    expect(canvas.nodes.b!.position).toBeDefined();
    expect((await call('PUT', `project/${slug}/flows/${flow.id}/canvas`, { nodes, edges: {}, version: 0 })).body).toMatchObject({ code: 'ERR_FLOW_CHANGED' });
    expect((await call('PUT', `project/${slug}/flows/${flow.id}/canvas`, { nodes, edges: { e: { fromNode: 'b', toNode: 'a' } } })).body).toMatchObject({ code: 'ERR_FLOW_EDGE_INVALID' });
    expect((await call('PUT', `project/${slug}/flows/${flow.id}/canvas`, { nodes: { x: { ref: ep('gone') } }, edges: {} })).body).toMatchObject({ code: 'ERR_FLOW_NODE_MISSING' });
    const state = bodyOf<{ state: string }>(await call('GET', `project/${slug}/flows/${flow.id}/state`));
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Buffer.from(state.state, 'base64'));
    expect([...doc.getMap('nodes').keys()].sort()).toEqual(['a', 'b']);
  });

  it('renames, refuses a taken name, lays out, restores and deletes a flow without taking access away', async () => {
    const flow = await createFlow('Layout');
    await call('POST', `project/${slug}/flows/${flow.id}/connections`, { from: ep(page), to: ep(me) });
    expect((await call('PATCH', `project/${slug}/flows/${flow.id}`, { name: 'Chain' })).body).toMatchObject({ code: 'ERR_FLOW_NAME_EXISTS' });
    expect(bodyOf<Flow>(await call('PATCH', `project/${slug}/flows/${flow.id}`, { name: 'Laid out' })).name).toBe('Laid out');
    const laid = bodyOf<Flow>(await call('POST', `project/${slug}/flows/${flow.id}/layout`));
    const [from, to] = [laid.nodes.find((node) => node.ref.id === page)!, laid.nodes.find((node) => node.ref.id === me)!];
    expect(from.position.x).toBeLessThan(to.position.x);
    expect((await restore('FLOW', flow.id, 1)).status).toBe(200);
    expect((await readFlow(flow.id)).name).toBe('Layout');
    expect((await call('DELETE', `project/${slug}/flows/${flow.id}`)).status).toBe(200);
    expect((await call('GET', `project/${slug}/connections/${connectionIdOf({ type: 'endpoint', id: page }, { type: 'endpoint', id: me })}`)).status).toBe(200);
  });

  it('lists what a node can show in the palette, and the flows of an endpoint as its lineage', async () => {
    const palette = bodyOf<Record<string, { id: string; label: string }[]>>(await call('GET', `project/${slug}/flows/palette`));
    expect(palette.functions!.map((entry) => entry.label)).toContain('Sync');
    expect(palette.actors!.map((entry) => entry.label)).toEqual(expect.arrayContaining(['World', 'Signed in']));
    const lineage = bodyOf<Flow[]>(await call('GET', `project/${slug}/services/${api}/endpoints/${signup}/lineage`));
    expect(lineage.map((flow) => flow.name)).toContain('Chain');
  });
});

describe('deleting an element', () => {
  it('takes its connections and its nodes on every flow along, after the cascade check named them', async () => {
    const doomed = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${web}/endpoints`, { name: 'doomed', method: 'GET', path: '/doomed' })).id;
    const flow = await createFlow('Doomed');
    await connect(ep(doomed), fn(sync), { flowId: flow.id });
    const check = bodyOf<Check>(await call('GET', `project/${slug}/services/${web}/endpoints/${doomed}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual(['connection', 'flow']);
    expect((await call('DELETE', `project/${slug}/services/${web}/endpoints/${doomed}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect(await getDb().connection.count({ where: { project_id: projectId, from_id: doomed } })).toBe(0);
    expect((await readFlow(flow.id)).nodes).toEqual([]);
  });
});

describe('actors', () => {
  it('has World and Signed in in every project, makes role actors, and refuses to change or delete the built-in ones', async () => {
    const actors = bodyOf<Actor[]>(await call('GET', `project/${slug}/actors`));
    expect(actors.filter((actor) => actor.builtIn).map((actor) => [actor.name, actor.identity.kind]).sort()).toEqual([['Signed in', 'authenticated'], ['World', 'public']]);
    const admin = bodyOf<Actor>(await call('POST', `project/${slug}/actors`, { name: 'Admin' }));
    expect(admin.identity).toEqual({ kind: 'role', role: 'Admin' });
    expect((await call('POST', `project/${slug}/actors`, { name: ' admin ' })).body).toMatchObject({ code: 'ERR_ACTOR_NAME_EXISTS' });
    expect((await call('POST', `project/${slug}/actors`, { name: 'Bad', role: 'no spaces' })).status).toBe(400);
    expect(bodyOf<Actor>(await call('PATCH', `project/${slug}/actors/${admin.id}`, { role: 'admin' })).identity.role).toBe('admin');
    const world = actors.find((actor) => actor.name === 'World')!;
    expect((await call('DELETE', `project/${slug}/actors/${world.id}`)).body).toMatchObject({ code: 'ERR_ACTOR_BUILT_IN' });
    expect((await call('PATCH', `project/${slug}/actors/${world.id}`, { name: 'Everyone' })).body).toMatchObject({ code: 'ERR_ACTOR_BUILT_IN' });
    await connect({ type: 'actor', id: admin.id }, ep(me));
    expect((await call('DELETE', `project/${slug}/actors/${admin.id}`)).body).toMatchObject({ code: 'ERR_ACTOR_IN_USE' });
  });
});

describe('workloads', () => {
  it('groups services, a service in at most one workload, and lets a deleted service leave its workload', async () => {
    const made = await call('POST', `project/${slug}/workloads`, { name: 'core', serviceIds: [api, web] });
    expect(made.status).toBe(201);
    const core = bodyOf<Workload>(made);
    expect(core.serviceIds).toEqual([api, web]);
    expect((await call('POST', `project/${slug}/workloads`, { name: 'edge', serviceIds: [web] })).body).toMatchObject({ code: 'ERR_WORKLOAD_SERVICE_TAKEN' });
    expect((await call('POST', `project/${slug}/workloads`, { name: 'Edge App', serviceIds: [web] })).status).toBe(400);
    expect((await call('POST', `project/${slug}/workloads`, { name: 'edge', serviceIds: [] })).status).toBe(400);
    expect(bodyOf<Workload>(await call('PATCH', `project/${slug}/workloads/${core.id}`, { serviceIds: [api] })).serviceIds).toEqual([api]);
    const edge = bodyOf<Workload>(await call('POST', `project/${slug}/workloads`, { name: 'edge', serviceIds: [web] }));
    const check = bodyOf<Check>(await call('GET', `project/${slug}/services/${web}/can-delete`));
    expect((await call('DELETE', `project/${slug}/services/${web}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect((await call('GET', `project/${slug}/workloads/${edge.id}`)).status).toBe(404);
    expect((await call('DELETE', `project/${slug}/workloads/${core.id}`)).status).toBe(200);
  });
});
