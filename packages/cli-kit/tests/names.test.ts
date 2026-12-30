import { describe, expect, it } from 'bun:test';
import { resolveNames, sendWithNames } from '../src/names';
import { CliError } from '../../core/src/errors';
import { describeOption } from '../src/commander';
import { Option } from 'commander';

const S1 = '11111111-1111-4111-8111-111111111111';
const D1 = '22222222-2222-4222-8222-222222222222';
const lists: Record<string, unknown> = {
  '/project-service/p/services': [{ id: S1, name: 'orders' }, { id: 'x', name: 'twin' }, { id: 'y', name: 'twin' }],
  [`/project-service/p/services/${S1}/endpoints`]: { data: [{ id: 'e1', name: 'get order' }] },
  '/project-service/p/data-types': { data: [{ id: D1, name: 'Order' }] },
};
const calls: string[] = [];
const list = async (path: string) => {
  calls.push(path);
  return lists[path];
};

describe('names where ids are asked for', () => {
  it('replaces a name in the path and in the body, one list per resource', async () => {
    calls.length = 0;
    const request = await resolveNames({ method: 'POST', path: '/project-service/p/services/orders/endpoints', body: { bodyDatatypeId: 'Order', responseDataTypes: [{ dataTypeId: 'Order' }] } }, list);
    expect(request.path).toBe(`/project-service/p/services/${S1}/endpoints`);
    expect(request.body).toEqual({ bodyDatatypeId: D1, responseDataTypes: [{ dataTypeId: D1 }] });
    expect(calls).toEqual(['/project-service/p/services', '/project-service/p/data-types']);
  });

  it('finds an endpoint of a service by its name (benchmark: delete "get order" found no endpoint get%20order)', async () => {
    const path = async (from: string) => (await resolveNames({ method: 'DELETE', path: from }, list)).path;
    expect(await path('/project-service/p/services/orders/endpoints/get%20order')).toBe(`/project-service/p/services/${S1}/endpoints/e1`);
    expect(await path('/project-service/p/services/orders/endpoints/get%20order/can-delete')).toBe(`/project-service/p/services/${S1}/endpoints/e1/can-delete`);
    expect(await path('/project-service/p/services/orders/can-delete')).toBe(`/project-service/p/services/${S1}/can-delete`);
  });

  it('speaks of the typed name again when the call is refused', async () => {
    const send = async (request: { body?: unknown }) => {
      const id = (request.body as { serviceId: string }).serviceId;
      throw new CliError('usage', `service ${id} has no endpoint yet`, `genara model endpoints create --service ${id}`, { status: 422 });
    };
    const refused = await sendWithNames({ method: 'POST', path: '/project-service/p/databases/d/links', body: { serviceId: 'orders' } }, list, send).catch((error: CliError) => error);
    expect(refused).toBeInstanceOf(CliError);
    expect([refused.message, refused.hint, refused.status]).toEqual(['service orders has no endpoint yet', 'genara model endpoints create --service orders', 422]);
  });

  it('writes a field whose type names an enum as the type of its values with the enum', async () => {
    const enums = { '/project-service/p/enums': [{ id: 'e1', name: 'State', kind: 'string' }, { id: 'e2', name: 'Size', kind: 'number' }] } as Record<string, unknown>;
    const fields = [{ name: 'a', type: 'State', enumId: null }, { name: 'b', type: 'Size' }, { name: 'c', type: 'Order' }, { name: 'd', type: 'STRING', enumId: null }, { name: 'e', type: 'Nope' }];
    const request = await resolveNames({ method: 'POST', path: '/project-service/p/data-types', body: { fields } }, async (path) => enums[path] ?? lists[path]);
    expect(request.body as unknown).toEqual({ fields: [{ name: 'a', type: 'STRING', enumId: 'e1' }, { name: 'b', type: 'INTEGER', enumId: 'e2' }, { name: 'c', type: 'Order' }, { name: 'd', type: 'STRING', enumId: null }, { name: 'e', type: 'Nope' }] });
  });

  it('finds an element a plugin applies to by its type', async () => {
    const appliesTo = [{ type: 'service', id: 'orders', config: { options: { health: false } } }, { type: 'event', id: 'orders' }, { type: 'field', id: 'orders' }];
    const events = { '/project-service/p/events': [{ id: 'ev1', name: 'orders' }] } as Record<string, unknown>;
    const request = await resolveNames({ method: 'PATCH', path: '/project-service/p/plugins/genara/kafka', body: { appliesTo } }, async (path) => events[path] ?? lists[path]);
    expect(request.body).toEqual({ appliesTo: [{ ...appliesTo[0]!, id: S1 }, { type: 'event', id: 'ev1' }, { type: 'field', id: 'orders' }] });
  });

  it('leaves ids, unknown names and other paths alone', async () => {
    calls.length = 0;
    expect((await resolveNames({ method: 'GET', path: `/project-service/p/services/${S1}` }, list)).path).toBe(`/project-service/p/services/${S1}`);
    expect((await resolveNames({ method: 'GET', path: '/project-service/p/services/nope' }, list)).path).toBe('/project-service/p/services/nope');
    expect((await resolveNames({ method: 'GET', path: '/plugin-service/catalog' }, list)).path).toBe('/plugin-service/catalog');
  });

  it('refuses a name two entries share, with their ids', async () => {
    await expect(resolveNames({ method: 'GET', path: '/project-service/p/services/twin' }, list)).rejects.toMatchObject({ message: '2 services are called "twin"' });
  });

  it('says so in the help', () => {
    expect(describeOption(new Option('--service <value>', 'id of the service'))).toBe('id or name of the service');
    expect(describeOption(new Option('--service-ids <value...>', 'ids of the services the plugin renders'))).toBe('ids or names of the services the plugin renders');
  });
});
