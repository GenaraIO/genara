import { describe, expect, it } from 'bun:test';
import { describeLanguage, findKind, KINDS, nameEndpoint, readConnect, readDelete, readLineEntry, readThing, splitLine } from '../src/lines';

const read = (line: string) => readThing(splitLine(line));

describe('the lines of the model', () => {
  it('reads the example of every kind', () => {
    for (const kind of KINDS) expect(read(kind.example).resource).toBe(kind.resource);
  });

  it('keeps the rules of a field with it, with commas or without', () => {
    const fields = ['id:STRING', 'note:STRING? max=200', 'code:STRING pattern=^\\d{1,4}$', 'tags:STRING[]?'];
    expect(read(`type Order ${fields.join(' ')}`).entry).toEqual({ name: 'Order', fields });
    expect(read(`type Order ${fields.join(', ')}`).entry).toEqual({ name: 'Order', fields });
    // As the shell hands them over: a field with its rules in quotes.
    expect(readThing(['type', 'Order', ...fields]).entry).toEqual({ name: 'Order', fields });
  });

  it('reads an endpoint with and without its service, its route in quotes or not', () => {
    const entry = { name: 'pay order', nameIsMade: true, method: 'POST', path: '/orders/:id/pay', body: 'Payment', responses: ['200 Order[]', '204'] };
    expect(read('endpoint POST /orders/:id/pay body=Payment 200 Order[] 204').entry).toEqual(entry);
    expect(read("endpoint orders 'post /orders/:id/pay' body=Payment -> '200 Order[]', 204").entry).toEqual({ ...entry, service: 'orders' });
    expect(read('endpoint GET /orders name="find orders" Order[]').entry).toEqual({ name: 'find orders', method: 'GET', path: '/orders', responses: ['200 Order[]'] });
  });

  it('names an endpoint by what it does', () => {
    const names = [['GET', '/orders'], ['GET', '/orders/:id'], ['POST', '/orders'], ['DELETE', '/tax-rates/:id'], ['POST', '/orders/:id/publish'], ['GET', '/orders/:id/lines'], ['GET', '/stats'], ['GET', '/health'], ['GET', '/']];
    expect(names.map(([method, path]) => nameEndpoint(method!, path!))).toEqual(['list orders', 'get order', 'create order', 'delete tax rate', 'publish order', 'list order lines', 'list stats', 'get health', 'get root']);
  });

  it('says what is missing or too much, with an example', () => {
    expect(() => read('widget a')).toThrow('"widget" is no kind of thing');
    expect(() => read('service')).toThrow('service: the name is missing');
    expect(() => read('service a /a b')).toThrow('service: b is too much');
    expect(() => read('type Order id')).toThrow('type: "id" is no name:type');
    expect(() => read('endpoint GET orders')).toThrow('the path "orders" starts with no /');
  });

  it('takes the other names of a kind', () => {
    expect(['services', 'data-types', 'data-type', 'cron-jobs', 'tables', 'external-tool'].map((word) => findKind(word).word)).toEqual(['service', 'type', 'type', 'cron', 'table', 'tool']);
  });

  it('reads two ends, whatever stands between them', () => {
    for (const line of ['World orders', 'World -> orders', 'World to orders']) expect(readConnect(splitLine(line))).toEqual({ from: 'World', to: 'orders' });
    expect(readConnect(splitLine('POST /orders stripe'))).toEqual({ from: 'POST /orders', to: 'stripe' });
    expect(readConnect(splitLine('Signed in orders:GET /orders flow=browse'))).toEqual({ from: 'Signed in', to: 'orders:GET /orders', flow: 'browse' });
    expect(readConnect(splitLine('reports shop read'))).toEqual({ from: 'reports', to: 'shop', access: 'read' });
    expect(() => readConnect(['World'])).toThrow('connect names only World');
    expect(() => readConnect(['a', 'b', 'c'])).toThrow('connect names 3 ends: a, b, c');
  });

  it('reads what a delete names', () => {
    expect(readDelete(splitLine('type Order'))).toMatchObject({ name: 'Order' });
    expect(readDelete(splitLine('endpoint orders GET /orders/:id'))).toMatchObject({ name: 'GET /orders/:id', service: 'orders' });
    expect(readDelete(splitLine('endpoint list orders'))).toMatchObject({ name: 'list orders' });
  });

  it('reads the entries YAML makes of a line', () => {
    expect(readLineEntry({ 'type Order id': 'STRING min=1' })).toEqual(['type', 'Order', 'id:', 'STRING', 'min=1']);
    expect(readThing(readLineEntry({ 'type Order id': 'STRING min=1' })).entry).toEqual({ name: 'Order', fields: ['id: STRING min=1'] });
    expect(readThing(readLineEntry({ 'type Order': ['id:STRING min=1', { note: 'STRING?' }] })).entry).toEqual({ name: 'Order', fields: ['id:STRING min=1', 'note: STRING?'] });
  });

  it('shows every kind in the grammar', () => {
    const text = describeLanguage();
    for (const kind of KINDS) expect(text).toContain(`"${kind.word}"`);
  });
});
