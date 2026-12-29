import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2, type PluginContext } from '@genara-io/plugin-sdk';
import { connectionsOf, ep, fn, runStack, stubSpec } from '@genara-io/plugin-testing';
import { Logger } from '@nestjs/common';
import ts from 'typescript';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { buildClientSpec } from './client-fixture';
import { startApp } from './running-app';

type Spec = PluginContext['specData'];

const APP = 'services/Billing Service/';

const renderStore = async (change: (spec: Spec) => void = () => undefined): Promise<MemoryStore> => {
  const parsed = parseManifestV2(manifestJson);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const { manifest } = parsed;
  const store = new MemoryStore();
  const specData = { ...buildClientSpec(change), plugins: [{ id: manifest.id, version: manifest.version, enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] }] } as never;
  const result = await runStack(store, { plugins: [{ manifest, module }], services: [], spec: stubSpec(), specData });
  expect(result.errors).toEqual([]);
  return store;
};

const render = async (change?: (spec: Spec) => void): Promise<Record<string, string>> => {
  const store = await renderStore(change);
  return Object.fromEntries(store.list().filter((path) => path.startsWith(APP)).map((path) => [path.slice(APP.length), store.read(path)!]));
};

const stamps = { createdAt: new Date(0), updatedAt: new Date(0) };

const addType = (spec: Spec, id: string, name: string, fields: Record<string, [dataTypeId: string, extra?: object]>, extra: object = {}): void => {
  spec.dataTypes[id] = { ...stamps, id, name, isPredefined: false, ...extra } as Spec['dataTypes'][string];
  for (const [field, [dataTypeId, more]] of Object.entries(fields)) {
    spec.fields[`${id}-${field}`] = { ...stamps, id: `${id}-${field}`, name: field, parentDataTypeId: id, dataTypeId, isRequired: true, ...more } as Spec['fields'][string];
  }
};

/** The shipment also has a parcel in it, which holds parcels, and catalog answers a type without a date. */
const addParcels = (spec: Spec): void => {
  addType(spec, 'dt-parcel', 'Parcel', { 'packed-at': ['dt-date', { isRequired: false, isNullable: true }], parcels: ['dt-parcel', { isArray: true, isRequired: false }] });
  addType(spec, 'dt-carrier', 'Carrier', { name: ['dt-string'] });
  addType(spec, 'dt-shipment', 'Shipment', {
    parcel: ['dt-parcel', { isRequired: false }],
    carrier: ['dt-carrier', { isRequired: false }],
    stops: ['dt-date', { isArray: true, isRequired: false }],
    day: ['dt-date', { isRequired: false, constraints: { format: 'date' } }],
  });
};

/** `pay` takes the shipment as its body: the same type is an answer of orders and a request of this app. */
const shareShipment = (spec: Spec): void => {
  addParcels(spec);
  spec.endpoints['pay']!.bodyDatatypeId = 'dt-shipment';
};

/** Below the plugin, so the files find its packages. */
const writeApp = (files: Record<string, string>): string => {
  const folder = mkdtempSync(join(import.meta.dir, '..', '.running-app-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  return folder;
};

describe('the data types of the calls to other services', () => {
  it('are interfaces, also inside each other, and a constant says where the dates are', async () => {
    const files = await render(addParcels);
    for (const name of ['shipment', 'parcel', 'carrier', 'shipment-key', 'shipment-filter']) expect(files[`src/dto/${name}.dto.ts`]).toMatch(/^export interface \w+ \{$/m); // the line that opens an interface
    const client = files['src/service-clients/orders.client.ts']!.replace(/\s+/g, ' '); // any run of spaces and line breaks is one space
    expect(client).toContain('const SHIPMENT_DATES: DateFields = { sentAt: true, parcel: () => PARCEL_DATES, stops: true');
    expect(client).toContain("const PARCEL_DATES: DateFields = { 'packed-at': true, parcels: () => PARCEL_DATES");
    expect(client).not.toContain('CARRIER_DATES');
  });

  it('go out and come back under the names of the model where the code has its own', async () => {
    const plain = await render(addParcels);
    const files = await render((spec) => {
      addParcels(spec);
      addType(spec, 'dt-shipment', 'Shipment', { ['constructor' as string]: ['dt-date'] });
    });
    expect(files['src/dto/shipment.dto.ts']).toContain('constructor_: Date;');
    expect(files['src/service-clients/orders.client.ts']).toContain('constructor_: true');
    const shared = files['src/service-clients/call-service.ts']!;
    for (const text of ["import { toCode, toModel, toModelName } from '../utils/field-names';", '[toModelName(key), toText(item)]', 'JSON.stringify(request.body, toModel)', 'JSON.parse(text, toCode)']) {
      expect(shared).toContain(text);
      expect(plain['src/service-clients/call-service.ts']).not.toContain(text);
    }
  });

  it('stay classes where the app itself has them in a route, a function or an event, and where the model says so', async () => {
    const shared = await render(shareShipment);
    for (const name of ['shipment', 'parcel', 'carrier']) expect(shared[`src/dto/${name}.dto.ts`]).toMatch(/^export class \w+ \{$/m); // the line that opens a class
    expect(shared['src/dto/shipment-key.dto.ts']).toContain('export interface ShipmentKey');
    expect(shared['src/service-clients/orders.client.ts']).toContain('return readClass(Shipment, answer) as Shipment;');
    expect(shared['src/service-clients/call-service.ts']).not.toContain('readDates');

    const inFunction = await render((spec) => void (spec.functions['nightly']!.outputDataTypeId = 'dt-shipment'));
    expect(inFunction['src/dto/shipment.dto.ts']).toContain('export class Shipment');
    const inEvent = await render((spec) => {
      spec.events = { sent: { ...stamps, id: 'sent', name: 'sent', payloadDataTypeId: 'dt-shipment' } } as unknown as Spec['events'];
      spec.connections = { ...spec.connections, sent: { ...Object.values(connectionsOf([fn('nightly'), ep('pay')]))[0]!, id: 'sent', to: { type: 'event', id: 'sent' } } as Spec['connections'][string] };
    });
    expect(inEvent['src/dto/shipment.dto.ts']).toContain('export class Shipment');
    const named = await render((spec) => void (spec.dataTypes['dt-shipment']!.declarationStyle = 'class-validator'));
    expect(named['src/dto/shipment.dto.ts']).toContain('export class Shipment');
  });

  it.each([['alone', addParcels], ['shared with a request', shareShipment]] as const)('compile, %s', async (_name, change) => {
    const files = await render(change);
    const folder = writeApp(files);
    try {
      const { options } = ts.parseJsonConfigFileContent(JSON.parse(files['tsconfig.json']!), ts.sys, folder);
      const roots = Object.keys(files).filter((path) => path.endsWith('.ts')).map((path) => join(folder, path));
      const program = ts.createProgram(roots, { ...options, noEmit: true, incremental: false, strict: true, strictPropertyInitialization: change === addParcels, types: ['bun'] });
      // The methods of the services are empty, so those that owe an answer do not compile.
      const errors = ts.getPreEmitDiagnostics(program).filter(({ file }) => !file?.fileName.endsWith('.service.ts'));
      expect(errors.map(({ file, messageText }) => `${file?.fileName.slice(folder.length)}: ${ts.flattenDiagnosticMessageText(messageText, ' ')}`)).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }, 60_000);
});

/** `charge` takes a shipment, and catalog answers one. */
const CHARGES = `import { Injectable } from '@nestjs/common';
import { Parcel } from '../dto/parcel.dto';
import { Shipment } from '../dto/shipment.dto';
import { CatalogClient } from '../service-clients/catalog.client';

@Injectable()
export class ChargesService {
  constructor(private readonly catalog: CatalogClient) {}
  async charge(sent: Shipment) {
    const read = ({ sentAt, parcel }: Shipment) => [sentAt instanceof Date, parcel instanceof Parcel, parcel?.['packed-at'] instanceof Date];
    const answered = await this.catalog.browse();
    return { sent: [sent instanceof Shipment, ...read(sent)], answered: [answered instanceof Shipment, ...read(answered)], day: answered.day };
  }
}
`;

describe('a running app with a data type in a request of its own and in an answer', () => {
  it('checks the request, and has the classes and the dates in both', async () => {
    const at = '2026-01-02T03:04:05.000Z';
    const shipment = { orderId: '1', sentAt: at, parcel: { 'packed-at': at }, stops: [at], day: '2026-01-02' };
    const catalog = createServer((_request, response) => void response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(shipment)));
    await new Promise<void>((resolve) => catalog.listen(0, resolve));
    const store = await renderStore((spec) => {
      addParcels(spec);
      spec.endpoints['charge']!.bodyDatatypeId = 'dt-shipment';
      const answers = spec.endpointResponseDataTypeAssociations!;
      answers['browsed'] = { ...answers['get']!, id: 'browsed', endpointId: 'browse' };
    });
    const env = { AUTH_ISSUER: 'https://id.example.com', AUTH_JWKS_URL: 'http://localhost:9/jwks', AUTH_TOKEN_URL: 'http://localhost:9/token', AUTH_CLIENT_SECRET: 's3cret', ORDERS_URL: 'http://localhost:9' };
    const billing = await startApp(store, 'Billing Service', { ...env, CATALOG_URL: `http://localhost:${(catalog.address() as AddressInfo).port}` }, { 'src/charges/charges.service.ts': CHARGES });
    const send = (body: unknown) => fetch(`${billing.base}/charges`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    try {
      const answer = await send(shipment);
      expect({ status: answer.status, body: await answer.json() }).toEqual({ status: 201, body: { sent: [true, true, true, true], answered: [true, true, true, true], day: '2026-01-02' } });
      expect((await send({ ...shipment, sentAt: 'soon' })).status).toBe(400);
      expect((await send({ ...shipment, parcel: { 'packed-at': 'soon' } })).status).toBe(400);
    } finally {
      await billing.stop();
      catalog.close();
    }
  }, 30_000);
});

type Orders = Record<'getShipment' | 'listShipments' | 'markPaid', (...values: unknown[]) => Promise<unknown>>;

describe('a call to another service', () => {
  const OLD_ENV = { ...process.env };
  const log = spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  let folder: string;
  let server: Server;
  let respond: (response: ServerResponse) => void;
  /** Resolves when the other service sees the end of the connection. */
  let cut: Promise<void>;
  let token: Promise<string>;
  let orders: Orders;
  let checkLimits: () => unknown;

  const readLog = (): string[] => log.mock.calls.map(([line]) => String(line));
  const readFailure = (call: Promise<unknown>) => call.then(() => { throw new Error('the call did not fail'); }, (error: { status?: number; message: string; cause?: { name: string } }) => error);

  beforeAll(async () => {
    folder = writeApp(await render(addParcels));
    server = createServer((request, response) => {
      cut = new Promise((resolve) => request.socket.once('close', () => resolve()));
      respond(response);
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { OrdersClient } = (await import(join(folder, 'src/service-clients/orders.client.ts'))) as { OrdersClient: new (tokens: object) => Orders };
    const { ServiceClientsModule } = (await import(join(folder, 'src/service-clients/service-clients.module.ts'))) as { ServiceClientsModule: new () => unknown };
    orders = new OrdersClient({ getToken: () => token });
    checkLimits = () => new ServiceClientsModule();
  });

  beforeEach(() => {
    process.env.ORDERS_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
    delete process.env.ORDERS_TIMEOUT_MS;
    token = Promise.resolve('t0ken');
    respond = (response) => void response.writeHead(200, { 'content-type': 'application/json' }).write('{');
    log.mockClear();
  });

  afterEach(() => server.closeAllConnections());

  afterAll(() => {
    process.env = OLD_ENV;
    log.mockRestore();
    server.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it('reads the dates of an answer, however deep, and leaves the rest as it came', async () => {
    const at = '2026-01-02T03:04:05.000Z';
    const answer = { orderId: at, sentAt: at, parcel: { 'packed-at': null, parcels: [{ 'packed-at': at }, { parcels: [] }] }, carrier: { name: at }, stops: [at, at], day: '2026-01-02', isNew: [1, { at }] };
    respond = (response) => void response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify([answer, answer]));
    const date = new Date(at);
    const expected = { ...answer, sentAt: date, parcel: { 'packed-at': null, parcels: [{ 'packed-at': date }, { parcels: [] }] }, stops: [date, date] };
    expect(await orders.listShipments({})).toStrictEqual([expected, expected]);
    respond = (response) => void response.writeHead(200).end();
    expect(await orders.getShipment({ id: '1' })).toBeUndefined();
    expect(readLog()).toEqual([]);
  });

  it('ends when its time is over, and the log names the route without the id', async () => {
    process.env.ORDERS_TIMEOUT_MS = '50';
    const { status, message, cause } = await readFailure(orders.getShipment({ id: 'alice' }));
    expect({ status, message, cause: cause?.name }).toEqual({ status: 502, message: 'orders: no answer to GET /shipments/alice', cause: 'TimeoutError' });
    await cut;
    expect(readLog()).toEqual(['orders: no answer to GET /shipments/:id: TimeoutError']);
  });

  it('ends earlier when the caller says so, on the wire as well', async () => {
    expect((await readFailure(orders.getShipment({ id: '1' }, AbortSignal.timeout(50)))).cause?.name).toBe('TimeoutError');
    await cut;
    expect(readLog()).toHaveLength(1);

    const controller = new AbortController();
    respond = () => controller.abort();
    expect((await readFailure(orders.markPaid('1', controller.signal))).cause?.name).toBe('AbortError');
    await cut;
    expect(await readFailure(orders.markPaid('1', controller.signal))).toMatchObject({ status: 502 });
    // Nobody failed: the caller did not want the answer any more.
    expect(readLog()).toHaveLength(1);
  });

  it('does not wait for a token longer than the caller wants', async () => {
    token = new Promise(() => undefined);
    expect(await readFailure(orders.markPaid('1', AbortSignal.timeout(50)))).toMatchObject({ status: 502, message: 'orders: the issuer gave no token for it', cause: { name: 'TimeoutError' } });
  });

  it('names the code of a connection that does not come about, and nothing of the request', async () => {
    process.env.ORDERS_URL = 'http://localhost:1';
    await readFailure(orders.listShipments({ tags: ['secret'] }));
    expect(readLog()).toEqual([expect.stringMatching(/^orders: no answer to GET \/shipments: (ECONNREFUSED|ConnectionRefused)$/)]); // Node's code or that of bun
  });

  it('writes no line for an answer, whatever it says', async () => {
    respond = (response) => void response.writeHead(503).end('down');
    expect(await readFailure(orders.markPaid('1'))).toMatchObject({ status: 502, answeredStatus: 503, answer: 'down' });
    expect(readLog()).toEqual([]);
  });

  it.each([['5 s'], ['0'], ['-1'], ['1.5'], ['2147483648'], ['Infinity']])('does not start with the time limit %s', (value) => {
    process.env.ORDERS_TIMEOUT_MS = value;
    expect(checkLimits).toThrow(`ORDERS_TIMEOUT_MS is "${value}", not a whole number of milliseconds from 1 to 2147483647`);
  });

  it('starts without a time limit or with an empty one', () => {
    expect(checkLimits).not.toThrow();
    process.env.ORDERS_TIMEOUT_MS = '';
    expect(checkLimits).not.toThrow();
  });
});
