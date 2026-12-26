import { describe, expect, it } from 'bun:test';
import { CliError } from '../../core/src/errors';
import { ElementResolver, resolveNames } from '../src/names';
import { sendAskingFirst } from '../src/cascade';

const BASE = '/project-service/p';
const palette = (actors = [{ id: 'ac_world', label: 'World' }]) => ({
  endpoints: [
    { id: 'ep_books', label: 'GET /books', detail: 'shop', serviceId: 'sv_shop' },
    { id: 'ep_books_admin', label: 'GET /books', detail: 'admin', serviceId: 'sv_admin' },
    { id: 'ep_create', label: 'POST /books', detail: 'shop', serviceId: 'sv_shop' },
  ],
  functions: [{ id: 'fn_charge', label: 'charge', detail: 'billing', serviceId: 'sv_billing' }],
  events: [{ id: 'ev_paid', label: 'paid', detail: 'Event' }],
  cronJobs: [],
  databases: [{ id: 'db_shop', label: 'shop', detail: 'Database' }],
  tools: [{ id: 'tl_stripe', label: 'stripe', detail: 'Tool' }],
  actors,
  services: [
    { id: 'sv_shop', name: 'shop' },
    { id: 'sv_admin', name: 'admin' },
    { id: 'sv_billing', name: 'billing' },
  ],
});

// A project in memory: the palette, the endpoints of each service by name, and actors made when first listed.
function fakeProject() {
  const calls: string[] = [];
  let actors = [{ id: 'ac_world', label: 'World' }];
  const list = async (path: string): Promise<unknown> => {
    calls.push(path);
    if (path === `${BASE}/flows/palette`) return palette(actors);
    if (path === `${BASE}/actors`) {
      actors = [...actors, { id: 'ac_signed_in', label: 'Signed in' }];
      return actors;
    }
    if (path === `${BASE}/services/sv_billing/endpoints`) return [{ id: 'ep_charge', name: 'charge', method: 'POST', path: '/charges' }];
    if (path === `${BASE}/services/sv_shop/endpoints`) return [{ id: 'ep_books', name: 'listBooks', method: 'GET', path: '/books' }];
    return [];
  };
  return { calls, resolver: new ElementResolver(BASE, list), list };
}

const refused = (promise: Promise<unknown>) => promise.then(() => null, (error: CliError) => error);

describe('the ends of a connection', () => {
  it('takes an id first, then an endpoint as METHOD /path, then a name', async () => {
    const { resolver } = fakeProject();
    expect(await resolver.recognize('fn_charge')).toMatchObject({ kind: 'element', ref: { type: 'function', id: 'fn_charge' } });
    expect(await resolver.recognize('post /books')).toMatchObject({ ref: { type: 'endpoint', id: 'ep_create' } });
    expect(await resolver.recognize('paid')).toMatchObject({ ref: { type: 'event', id: 'ev_paid' } });
    expect(await resolver.recognize('listBooks')).toMatchObject({ ref: { type: 'endpoint', id: 'ep_books' } });
    expect(await resolver.recognize('WORLD')).toMatchObject({ ref: { type: 'actor', id: 'ac_world' } });
  });

  it('tells an endpoint two services have apart by service:METHOD /path, and lists both without it', async () => {
    const { resolver } = fakeProject();
    expect(await resolver.recognize('admin:GET /books')).toMatchObject({ ref: { id: 'ep_books_admin' } });
    const error = await refused(resolver.recognize('GET /books'));
    expect(error?.message).toBe('2 elements are called "GET /books"');
    expect(error?.hint).toContain('endpoint GET /books (shop): ep_books');
    expect(error?.hint).toContain('endpoint GET /books (admin): ep_books_admin');
  });

  it('lists every kind a name matches, with the ids', async () => {
    const { resolver } = fakeProject();
    const error = await refused(resolver.recognize('charge'));
    expect(error?.message).toBe('2 elements are called "charge"');
    expect(error?.hint).toContain('function charge (billing): fn_charge');
    expect(error?.hint).toContain('endpoint charge (POST /charges in billing): ep_charge');
  });

  it('takes no service where one element is asked for, and says what to name', async () => {
    const { resolver } = fakeProject();
    const error = await refused(resolver.recognize('billing', { service: 'refused' }));
    expect(error?.message).toBe('billing is a service, and a service is no end of a connection');
    expect(error?.hint).toContain('genara model show endpoint');
    expect(await resolver.recognize('billing', { service: 'only' })).toEqual({ kind: 'service', id: 'sv_billing', label: 'billing' });
    // A database that shares the name of a service is the database without --all, the service with it.
    expect(await resolver.recognize('shop', { service: 'refused' })).toMatchObject({ ref: { type: 'database', id: 'db_shop' } });
    expect(await resolver.recognize('shop', { service: 'only' })).toMatchObject({ kind: 'service', id: 'sv_shop' });
  });

  it('names the closest when nothing matches', async () => {
    const { resolver } = fakeProject();
    const error = await refused(resolver.recognize('POST /book'));
    expect([error?.code, error?.message]).toEqual(['not_found', 'no endpoint POST /book']);
    expect(error?.hint).toStartWith('The closest: endpoint POST /books');
    expect((await refused(resolver.recognize('chrge')))?.hint).toStartWith('The closest: function charge');
  });

  it('finds Signed in, which comes with the first list of the actors', async () => {
    const { resolver, calls } = fakeProject();
    expect(await resolver.recognize('Signed in')).toMatchObject({ ref: { type: 'actor', id: 'ac_signed_in' } });
    expect(calls).toContain(`${BASE}/actors`);
  });

  it('takes one endpoint of a tool as tool#key, and a connection by its id where one is asked for', async () => {
    const { resolver } = fakeProject();
    expect(await resolver.recognize('stripe#charges')).toMatchObject({ ref: { type: 'externalTool', id: 'tl_stripe', endpointKey: 'charges' } });
    expect((await refused(resolver.recognize('paid#x')))?.message).toContain('names an endpoint of');
    expect(await resolver.recognize('cn_abc123', { connection: true })).toEqual({ kind: 'connection', id: 'cn_abc123' });
  });

  it('resolves names in the query: --of any element, --flow and --service by name', async () => {
    const lists: Record<string, unknown> = {
      [`${BASE}/flows/palette`]: palette(),
      [`${BASE}/flows`]: [{ id: 'fl_1', name: 'checkout' }],
      [`${BASE}/services`]: [{ id: 'sv_shop', name: 'shop' }],
    };
    const request = await resolveNames({ method: 'GET', path: `${BASE}/connections`, query: { of: 'POST /books', flow: 'checkout', unflowed: undefined } }, async (path) => lists[path]);
    expect(request.query).toEqual({ of: 'ep_create', flow: 'fl_1', unflowed: undefined });
    const functions = await resolveNames({ method: 'GET', path: `${BASE}/functions`, query: { serviceId: 'shop' } }, async (path) => lists[path]);
    expect(functions.query).toEqual({ serviceId: 'sv_shop' });
  });
});

describe('a write refused with its plan', () => {
  const inFlows = new CliError('conflict', 'flows draw some of these connections (409 ERR_CONNECTION_IN_FLOWS)', undefined, {
    body: { code: 'ERR_CONNECTION_IN_FLOWS', params: { planHash: 'h1', references: [{ label: 'Flows', items: [{ label: 'checkout' }] }] } },
  });
  const request = { method: 'POST', path: `${BASE}/connections/revoke-all`, body: { serviceId: 'sv_shop' }, query: {} };

  it('lists the flows, asks, and sends again with cascade and the plan of the refusal', async () => {
    const sent: { query?: Record<string, unknown> }[] = [];
    const said: string[] = [];
    const send = async (next: { query?: Record<string, unknown> }) => {
      sent.push(next);
      if (next.query?.cascade !== true) throw inFlows;
      return { removed: 2 };
    };
    const answer = await sendAskingFirst(request, send, { yes: false, interactive: true, ask: async () => true, say: (line) => said.push(line) }, { doing: 'They go off', done: 'Done.' });
    expect(answer).toEqual({ removed: 2 });
    expect(sent.at(-1)?.query).toEqual({ cascade: true, plan: 'h1' });
    expect(said).toEqual(['They go off:', '  Flows: checkout', 'Done.']);
  });

  it('changes nothing without a terminal or --yes', async () => {
    const send = async () => {
      throw inFlows;
    };
    expect(await refused(sendAskingFirst(request, send, { yes: false, interactive: false, ask: async () => true, say: () => undefined }, { doing: '', done: '' }))).toBe(inFlows);
  });
});
