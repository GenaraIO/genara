import { describe, expect, it } from 'bun:test';
import { CliError } from '../../../packages/core/src/errors';
import { applyModel, readModelFile } from '../src/apply';
import type { ApiRequest } from '../src/transport';

// A project in memory: one list per path, POST adds, PATCH changes; every write is recorded.
function fakeApi(lists: Record<string, { id: string; name: string }[]>) {
  const writes: ApiRequest[] = [];
  let next = 0;
  const send = async (request: ApiRequest): Promise<unknown> => {
    if (request.method === 'GET') return lists[request.path] ?? [];
    writes.push(request);
    if (request.method === 'POST') {
      const row = { id: `id-${++next}`, name: (request.body as { name: string }).name };
      (lists[request.path] ??= []).push(row);
      return row;
    }
    return {};
  };
  return { send, writes };
}

const P = '/project-service/shop';

describe('genara model apply', () => {
  it('reads YAML with keys in either spelling and fields in short', () => {
    const model = readModelFile('shop.yaml', "dataTypes:\n  - name: Order\n    fields: [id:STRING, 'tags:STRING[]?', {name: total, type: DOUBLE}]\n");
    expect(model['data-types']![0]!.fields).toEqual([
      { name: 'id', type: 'STRING', isRequired: true, isArray: false },
      { name: 'tags', type: 'STRING', isRequired: false, isArray: true },
      { isRequired: true, isArray: false, name: 'total', type: 'DOUBLE' },
    ]);
  });

  it('refuses an unknown resource, an entry without a name and an endpoint without its service', () => {
    expect(() => readModelFile('x.yaml', 'widgets:\n  - name: a\n')).toThrow('widgets is no resource of the model');
    expect(() => readModelFile('x.yaml', 'services:\n  - baseUrl: /a\n')).toThrow('has no name');
    expect(() => readModelFile('x.yaml', 'endpoints:\n  - name: List\n')).toThrow('names no service');
  });

  it('changes what exists by name, creates the rest, services before what belongs to them', async () => {
    const api = fakeApi({ [`${P}/services`]: [{ id: 's1', name: 'orders' }] });
    const model = readModelFile('shop.yaml', 'endpoints:\n  - {service: billing, name: Pay, method: POST, path: /pay}\nservices:\n  - {name: orders, baseUrl: /orders}\n  - {name: billing}\n');
    const changes = await applyModel(model, 'shop', api.send);
    expect(changes).toEqual([
      { action: 'update', resource: 'services', name: 'orders' },
      { action: 'create', resource: 'services', name: 'billing' },
      { action: 'create', resource: 'endpoints', name: 'Pay' },
    ]);
    expect(api.writes.map((write) => `${write.method} ${write.path}`)).toEqual([`PATCH ${P}/services/s1`, `POST ${P}/services`, `POST ${P}/services/billing/endpoints`]);
    // The service goes into the path, not into the body.
    expect(api.writes[2]!.body).toEqual({ name: 'Pay', method: 'POST', path: '/pay' });
  });

  it('creates a data type after the new ones it names, and types that name each other in two steps', async () => {
    const api = fakeApi({});
    const model = readModelFile('shop.yaml', "data-types:\n  - {name: Basket, fields: ['lines:Line[]', 'owner:Customer']}\n  - {name: Line, fields: [sku:STRING, basket:Basket]}\n  - {name: Customer, fields: [email:STRING]}\n");
    const changes = await applyModel(model, 'shop', api.send);
    expect(changes.map((change) => `${change.action} ${change.name}`)).toEqual(['create Customer', 'create Basket', 'create Line', 'update Basket']);
    expect((api.writes[1]!.body as { fields: unknown[] }).fields).toEqual([]);
  });

  it('writes nothing with --plan, also for the endpoints of a service the file creates', async () => {
    const api = fakeApi({});
    const model = readModelFile('shop.yaml', 'services:\n  - {name: billing}\nendpoints:\n  - {service: billing, name: Pay}\n');
    expect(await applyModel(model, 'shop', api.send, { plan: true })).toEqual([
      { action: 'create', resource: 'services', name: 'billing' },
      { action: 'create', resource: 'endpoints', name: 'Pay' },
    ]);
    expect(api.writes).toEqual([]);
  });

  it('names the entry of the file when the API refuses its write', async () => {
    const api = fakeApi({});
    const send = async (request: ApiRequest): Promise<unknown> => {
      if (request.method === 'POST') throw new CliError('usage', 'the input was refused: fields.0.isArray (400 ERR_VALIDATION: fields.0.isArray: Invalid input: expected boolean, received undefined)', 'See --help.');
      return api.send(request);
    };
    const model = readModelFile('shop.yaml', 'data-types:\n  - {name: Order, fields: [{name: id, type: STRING}]}\n');
    const refused = applyModel(model, 'shop', send);
    await expect(refused).rejects.toThrow('data-types Order: the input was refused: fields.0.isArray (400 ERR_VALIDATION: fields.0.isArray: Invalid input: expected boolean, received undefined)');
    await expect(refused).rejects.toMatchObject({ code: 'usage', hint: 'See --help.' });
  });
  it('writes functions flat with their service in the body, and a workload with its services', async () => {
    const api = fakeApi({
      [`${P}/services`]: [{ id: 's1', name: 'billing' }, { id: 's2', name: 'orders' }],
      [`${P}/functions`]: [{ id: 'f1', name: 'charge', serviceId: 's2' } as { id: string; name: string }, { id: 'f2', name: 'refund', serviceId: 's1' } as { id: string; name: string }],
    });
    const model = readModelFile('shop.yaml', 'functions:\n  - {service: billing, name: charge, outputDataTypeId: Invoice}\n  - {service: billing, name: refund}\nworkloads:\n  - {name: shop, services: [billing, orders]}\n');
    const changes = await applyModel(model, 'shop', api.send);
    // orders has a charge of its own: billing's is new.
    expect(changes.map((change) => `${change.action} ${change.resource} ${change.name}`)).toEqual(['create workloads shop', 'create functions charge', 'update functions refund']);
    expect(api.writes.map((write) => `${write.method} ${write.path}`)).toEqual([`POST ${P}/workloads`, `POST ${P}/functions`, `PATCH ${P}/functions/f2`]);
    expect(api.writes[0]!.body).toEqual({ name: 'shop', serviceIds: ['billing', 'orders'] });
    expect(api.writes[1]!.body).toEqual({ name: 'charge', outputDataTypeId: 'Invoice', serviceId: 'billing' });
  });
});
