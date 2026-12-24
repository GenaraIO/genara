import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { effectiveAccess, ProjectSpecificationSchema } from '@genara-io/model';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-spec-export-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('../modeling/api-call');
const { buildProjectSpecification, SpecExportError } = await import('../../src/spec/export');

let projectId = '';
let slug = '';
const path = (area: string) => `project/${slug}/${area}`;

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Spec Export');
  projectId = project.id;
  slug = project.slug;
});

describe('spec export from the tables', () => {
  it('builds a valid specification of a modelled example project', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', path('services'), { name: 'orders', baseUrl: '/api' }));
    const order = bodyOf<{ id: string }>(await call('POST', path('data-types'), { name: 'Order', fields: [{ name: 'title', type: 'string', isRequired: true, isArray: false }] }));
    const endpoint = await call('POST', path(`services/${service.id}/endpoints`), { name: 'List orders', method: 'GET', path: '/orders', responseDataTypes: [{ httpStatusCode: 200, dataTypeId: order.id }] });
    expect(endpoint.body).toMatchObject({ id: expect.any(String) });
    await call('POST', path('enums'), { name: 'Status', kind: 'string', members: [{ name: 'Open', value: 'open' }] });
    const database = bodyOf<{ id: string }>(await call('POST', path('databases'), { name: 'main', kind: 'relational' }));
    const table = await call('POST', path('tables'), { databaseId: database.id, name: 'orders', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }], foreignKeys: [] });
    expect(table.status).toBe(201);

    const spec = await buildProjectSpecification(projectId);
    expect(ProjectSpecificationSchema.safeParse(spec).success).toBe(true);
    expect(Object.values(spec.services).map((row) => row.name)).toEqual(['orders']);
    expect(Object.values(spec.endpoints)).toHaveLength(1);
    expect(Object.values(spec.endpointResponseDataTypeAssociations)[0]).toMatchObject({ httpStatusCode: 200, dataTypeId: order.id });
    expect(Object.values(spec.fields).some((field) => field.name === 'title' && field.dataTypeId === 'STRING')).toBe(true);
    expect(Object.values(spec.enums ?? {})).toHaveLength(1);
    expect(Object.values(spec.tables ?? {})).toHaveLength(1);
    expect(spec.dataTypes.STRING?.isPredefined).toBe(true);
  });

  it('exports a response without a data type without dataTypeId', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', path('services'), { name: 'removals', baseUrl: '/removals' }));
    const made = await call('POST', path(`services/${service.id}/endpoints`), { name: 'Remove order', method: 'DELETE', path: '/orders/:id', responseDataTypes: [{ httpStatusCode: 204 }] });
    expect(made.status).toBe(201);
    const spec = await buildProjectSpecification(projectId);
    expect(ProjectSpecificationSchema.safeParse(spec).success).toBe(true);
    const noBody = Object.values(spec.endpointResponseDataTypeAssociations).find((row) => row.httpStatusCode === 204);
    expect(noBody).toBeDefined();
    expect(noBody && 'dataTypeId' in noBody).toBe(false);
  });

  it('carries plugin installations as references', async () => {
    const { getDb } = await import('../../src/db');
    const now = new Date();
    await getDb().pluginInstallation.create({ data: { id: 'pi-1', project_id: projectId, plugin_id: 'genara/monorepo-base', version: '1.9.0', enabled: true, config: {}, service_ids: [], cron_job_ids: [], database_ids: [], tool_ids: [], created_at: now, updated_at: now } });
    const spec = await buildProjectSpecification(projectId);
    expect(spec.plugins).toEqual([{ id: 'genara/monorepo-base', version: '1.9.0', enabled: true, configuration: {}, serviceIds: [] }]);
  });

  it('exports a connection from World to an endpoint, drawn on a flow, as a public call', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', path('services'), { name: 'shop', baseUrl: '/shop' }));
    const endpoint = bodyOf<{ id: string }>(await call('POST', path(`services/${service.id}/endpoints`), { name: 'List items', method: 'GET', path: '/items', denyAll: false }));
    const world = bodyOf<{ id: string; name: string }[]>(await call('GET', path('actors'))).find((actor) => actor.name === 'World')!;
    const flow = bodyOf<{ id: string }>(await call('POST', path('flows'), { name: 'Browse' }));
    await call('POST', path('connections'), { from: { type: 'actor', id: world.id }, to: { type: 'endpoint', id: endpoint.id }, flowId: flow.id });
    const spec = await buildProjectSpecification(projectId);
    expect(spec.actors?.[world.id]).toMatchObject({ name: 'World', identity: { kind: 'public' } });
    expect(effectiveAccess(spec).calls).toContainEqual({ endpointId: endpoint.id, actorType: 'PUBLIC', actorRef: '*', actorId: world.id, flowIds: [flow.id] });
  });

  it('refuses an unknown project', async () => {
    await expect(buildProjectSpecification('missing')).rejects.toBeInstanceOf(SpecExportError);
  });
});
