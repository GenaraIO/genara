import { describe, expect, it } from 'bun:test';
import { resolveNames } from '../src/names';
import { describeOption } from '../src/commander';
import { Option } from 'commander';

const S1 = '11111111-1111-4111-8111-111111111111';
const D1 = '22222222-2222-4222-8222-222222222222';
const lists: Record<string, unknown> = {
  '/project-service/p/services': [{ id: S1, name: 'orders' }, { id: 'x', name: 'twin' }, { id: 'y', name: 'twin' }],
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
