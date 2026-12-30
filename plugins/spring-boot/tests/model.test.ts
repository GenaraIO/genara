import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { type ProjectSpecification, ProjectSpecificationSchema } from '@genara-io/model';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { ACTORS, actor, assertDeterministic, connectionsOf, ep, runStack, type StackInput, stubSpec } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { type App, CLEANUP_MS, hasImage, readLog, runApp, startApp, stopApp } from './running-app';

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const manifest = parsed.manifest;

const at = '2026-01-01T00:00:00.000Z';
const rows = <T extends object>(entries: Record<string, T>) => Object.fromEntries(Object.entries(entries).map(([id, row]) => [id, { createdAt: at, updatedAt: at, id, ...row }]));
const text = { dataTypeId: 'dt-string', isRequired: false };
const state = { ...text, enumId: 'en-state' };

/** `orders` takes enums at every place and calls `carrier`, which does too. */
const SPEC: ProjectSpecification = ProjectSpecificationSchema.parse({
  name: 'Model',
  slug: 'model',
  createdAt: at,
  updatedAt: at,
  services: rows({ orders: { name: 'orders' }, carrier: { name: 'carrier' }, plain: { name: 'plain' } }),
  dataTypes: rows({
    'dt-string': { name: 'STRING', isPredefined: true },
    'dt-integer': { name: 'INTEGER', isPredefined: true },
    'dt-shipment': { name: 'Shipment' },
    'dt-filter': { name: 'ShipmentFilter' },
    'dt-trace': { name: 'TraceHeaders' },
    'dt-label': { name: 'LabelForm' },
    'dt-line': { name: 'LabelLine' },
    'dt-path': { name: 'StatePath' },
  }),
  enums: rows({
    // The same name as the record, a value that looks like an index, and a member whose name is another member's value.
    'en-state': { name: 'Shipment', kind: 'string', description: 'Where a parcel is.', members: [{ name: 'in transit', value: 'in-transit' }, { name: 'In-Transit', value: 'DONE', description: 'Left */ us' }, { name: 'done', value: 'über "7"/5' }] },
    'en-level': { name: 'level', kind: 'number', members: [{ name: 'low', value: 10 }, { name: 'high', value: 20 }, { name: '3rd', value: -1 }] },
    'en-unused': { name: 'unused', kind: 'string', members: [{ name: 'a', value: 'a' }] },
  }),
  fields: rows({
    'f-id': { ...text, isRequired: true, name: 'id', parentDataTypeId: 'dt-shipment' },
    'f-state': { ...state, isRequired: true, name: 'state', parentDataTypeId: 'dt-shipment' },
    'f-level': { ...text, dataTypeId: 'dt-integer', enumId: 'en-level', name: 'risk_level', parentDataTypeId: 'dt-shipment' },
    'f-past': { ...state, isArray: true, name: 'past', parentDataTypeId: 'dt-shipment' },
    'q-state': { ...state, enumValues: ['in-transit', 'DONE'], name: 'state', parentDataTypeId: 'dt-filter' },
    'q-any': { ...state, isArray: true, name: 'any_of', parentDataTypeId: 'dt-filter' },
    'q-level': { ...text, dataTypeId: 'dt-integer', enumId: 'en-level', name: 'level', parentDataTypeId: 'dt-filter' },
    'q-size': { ...text, name: 'page_size', parentDataTypeId: 'dt-filter', constraints: { maxLength: 3 } },
    'h-state': { ...state, isRequired: true, name: 'x_state', parentDataTypeId: 'dt-trace' },
    'h-trace': { ...text, name: 'x_trace_id', parentDataTypeId: 'dt-trace', constraints: { maxLength: 5 } },
    'l-size': { ...text, isRequired: true, name: 'print_size', parentDataTypeId: 'dt-label' },
    'n-text': { ...text, name: 'line_text', parentDataTypeId: 'dt-line' },
    'l-state': { ...state, name: 'label_state', parentDataTypeId: 'dt-label' },
    'l-line': { ...text, name: 'lines', isArray: true, dataTypeId: 'dt-line', parentDataTypeId: 'dt-label' },
    'p-state': { ...state, isRequired: true, name: 'state', parentDataTypeId: 'dt-path' },
  }),
  endpoints: rows({
    create: { name: 'createShipment', method: 'POST', path: '/shipments', serviceId: 'orders', bodyDatatypeId: 'dt-shipment' },
    list: { name: 'listShipments', method: 'GET', path: '/shipments', serviceId: 'orders', queryParamDatatypeId: 'dt-filter' },
    state: { name: 'readState', method: 'GET', path: '/states/:state', serviceId: 'orders', pathParamDatatypeId: 'dt-path' },
    trace: { name: 'trace', method: 'PUT', path: '/traces', serviceId: 'orders', headerDatatypeId: 'dt-trace' },
    label: { name: 'label', method: 'PUT', path: '/labels', serviceId: 'orders', formDatatypeId: 'dt-label' },
    forward: { name: 'forward', method: 'POST', path: '/forward', serviceId: 'orders' },
    send: { name: 'send', method: 'PUT', path: '/parcels/:state', serviceId: 'carrier', pathParamDatatypeId: 'dt-path', queryParamDatatypeId: 'dt-filter', headerDatatypeId: 'dt-trace', bodyDatatypeId: 'dt-shipment' },
    print: { name: 'print', method: 'POST', path: '/labels', serviceId: 'carrier', formDatatypeId: 'dt-label' },
    ping: { name: 'ping', method: 'GET', path: '/ping', serviceId: 'plain' },
  }),
  endpointResponseDataTypeAssociations: rows({ 'r-send': { endpointId: 'send', dataTypeId: 'dt-shipment', httpStatusCode: 200 } }),
  actors: rows(ACTORS),
  connections: connectionsOf(
    ...['create', 'list', 'state', 'trace', 'label', 'forward', 'send', 'print', 'ping'].map((id) => [actor('world'), ep(id)] as [ReturnType<typeof actor>, ReturnType<typeof ep>]),
    [ep('forward'), ep('send')],
    [ep('forward'), ep('print')],
  ),
  flows: {},
  derivations: {},
  functions: {},
  events: {},
  variables: rows({
    name: { name: 'carrierName', value: '${HOME} "x"', description: 'Who brings it.' },
    key: { name: 'carrier key', kind: 'secret' },
    class: { name: 'class', value: 'a' },
    file: { name: 'hash code', kind: 'file', fileName: 'code.txt' },
    joined: { name: 'a_b', value: '1' },
    split: { name: 'ab', value: '2' },
    port: { name: 'port', value: '8080' },
    carrier: { name: 'carrier url', value: 'http://carrier' },
  }),
  variableServiceAssociations: rows(Object.fromEntries(['name', 'key', 'class', 'file', 'joined', 'split', 'port', 'carrier'].map((id) => [`a-${id}`, { serviceId: 'orders', variableId: id }]))),
});

const stack: StackInput = { plugins: [{ manifest, module }], services: Object.keys(SPEC.services).map((id) => ({ id })), spec: stubSpec(), specData: SPEC };
const render = async (): Promise<MemoryStore> => {
  const store = new MemoryStore();
  expect((await runStack(store, stack)).errors).toEqual([]);
  return store;
};

const ROOT = 'services/orders';
const SOURCES = `${ROOT}/src/main/java/app/orders`;
const listEnumFiles = (store: MemoryStore, service: string): string[] => store.list().filter((path) => path.startsWith(`services/${service}/`) && path.includes('/enums/')).map((path) => path.split('/').pop()!);

describe('genara/spring-boot enums as written', () => {
  it('writes the enums a service uses, each under a name no record has', async () => {
    const store = await render();
    expect(listEnumFiles(store, 'orders')).toEqual(['AllowedValues.java', 'Level.java', 'ModelEnum.java', 'ModelEnumBinding.java', 'ShipmentEnum.java']);
    expect(listEnumFiles(store, 'plain')).toEqual([]);
    const source = store.read(`${SOURCES}/enums/ShipmentEnum.java`)!;
    expect(source).toContain('/** Where a parcel is. */\npublic enum ShipmentEnum implements ModelEnum {\n  IN_TRANSIT("in-transit"),\n  /** Left *\\/ us */\n  IN_TRANSIT_2("DONE"),\n  DONE("über \\"7\\"/5");\n');
    expect(store.read(`${SOURCES}/enums/Level.java`)).toContain('  LOW(10),\n  HIGH(20),\n  VALUE_3RD(-1);\n\n  private final int value;');
  });

  it('gives every input its enum', async () => {
    const store = await render();
    const controller = store.read(`${SOURCES}/web/OrdersController.java`)!;
    expect(controller).toContain('readState(@PathVariable("state") ShipmentEnum state)');
    expect(controller).toContain('trace(@RequestHeader("x_state") ShipmentEnum xState, @RequestHeader(name = "x_trace_id", required = false) @Size(max = 5) String xTraceId)');
    expect(store.read(`${SOURCES}/model/ShipmentFilter.java`)).toContain('    @AllowedValues({"in-transit", "DONE"}) ShipmentEnum state,\n    @JsonProperty("any_of") @BindParam("any_of") List<ShipmentEnum> anyOf,\n    Level level,');
    expect(store.read(`${SOURCES}/model/Shipment.java`)).not.toContain('BindParam');
    expect(store.read(`${SOURCES}/clients/CarrierClient.java`)).toContain('Shipment send(@PathVariable("state") ShipmentEnum state, @ModelAttribute ShipmentFilter query, @RequestHeader TraceHeaders headers, @RequestBody Shipment body);');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack);
  });
});

describe('genara/spring-boot variables as written', () => {
  it('reads each variable once and hides the secrets', async () => {
    const store = await render();
    const settings = store.read(`${SOURCES}/config/Settings.java`)!;
    expect(settings.split('\n').filter((line) => line.includes('@NotBlank('))).toEqual([
      '    @NotBlank(message = "AB is not set") String ab,',
      '    @NotBlank(message = "A_B is not set") String aBNo2,',
      '    @NotBlank(message = "CARRIER_KEY is not set") String carrierKey,',
      '    @NotBlank(message = "CARRIER_NAME is not set") String carrierName,',
      '    @NotBlank(message = "CLASS is not set") String classValue,',
      '    @NotBlank(message = "HASH_CODE is not set") String hashCodeValue) {',
    ]);
    expect(settings).toContain('return "Settings[ab=" + ab + ", aBNo2=" + aBNo2 + ", carrierKey=(secret), carrierName=" + carrierName + ", classValue=" + classValue + ", hashCodeValue=(secret)]";');
    expect(store.read(`${SOURCES}/OrdersApplication.java`)).toContain('@SpringBootApplication\n@ConfigurationPropertiesScan\npublic class');
    const env = store.read(`${ROOT}/.env-example`)!;
    expect(env).toContain('CARRIER_KEY=\n');
    expect(env).toContain('CLASS="a"\n');
  });

  it('writes nothing of it into a service without variables', async () => {
    const store = await render();
    expect(store.list().filter((path) => path.startsWith('services/plain/') && path.includes('/config/'))).toEqual([]);
    expect(store.read('services/plain/src/main/java/app/plain/PlainApplication.java')).not.toContain('ConfigurationPropertiesScan');
    expect(store.read('services/plain/src/main/resources/application.yml')).not.toMatch(/configtree|\napp:/);
  });
});

// Fills the empty methods; their signatures stay the rendered ones.
const BODIES: Record<string, string> = {
  createShipment: 'return body;',
  listShipments: 'return query;',
  readState: 'return Map.of("state", state, "name", state.name());',
  trace: 'return Arrays.asList(xState, xTraceId);',
  label: 'return form;',
  forward: `carrierClient.print(new LabelForm("A 4", ShipmentEnum.DONE, null));
    return carrierClient.send(ShipmentEnum.DONE, new ShipmentFilter(ShipmentEnum.IN_TRANSIT, List.of(ShipmentEnum.IN_TRANSIT_2, ShipmentEnum.DONE), Level.VALUE_3RD, "2"),
        new TraceHeaders(ShipmentEnum.IN_TRANSIT_2, "t1"), new Shipment("1", ShipmentEnum.IN_TRANSIT, Level.LOW, List.of(ShipmentEnum.DONE)));`,
};

function fillController(path: string, source: string): string {
  if (!path.endsWith('/OrdersController.java')) return source;
  // A method with nothing or its call lines in it: its type, its name and its parameters.
  const filled = source.replace(/public \S+ (\w+)\((.*)\) \{\n(?: {4}.*\n)* {2}\}/g, (_match, name: string, parameters: string) => `public Object ${name}(${parameters}) {\n    ${BODIES[name]}\n  }`);
  return filled
    .replace('import org.springframework.web.bind.annotation.*;', 'import app.orders.config.Settings;\nimport app.orders.enums.*;\nimport java.util.*;\nimport org.springframework.web.bind.annotation.*;')
    .replace(
      `  OrdersController(CarrierClient carrierClient) {
    this.carrierClient = carrierClient;
  }
`,
      `  private final Settings settings;

  OrdersController(CarrierClient carrierClient, Settings settings) {
    this.carrierClient = carrierClient;
    this.settings = settings;
  }

  @GetMapping("/settings")
  public Object readSettings() {
    return List.of(settings.carrierName(), settings.carrierKey(), settings.toString());
  }
`,
    );
}

describe.skipIf(!hasImage)('genara/spring-boot enums and variables in a running app', () => {
  let app: App;
  let carrier: Server;
  let answer = 'in-transit';
  let calls: { route: string; state?: unknown; trace?: unknown; body: string }[] = [];
  const VARIABLES = { CARRIER_NAME: 'pigeon', CARRIER_KEY: 'k3y', CLASS: 'a', HASH_CODE: '/run/x', A_B: '1', AB: '2' };

  beforeAll(async () => {
    carrier = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      calls.push({ route: `${request.method} ${request.url}`, state: request.headers['x_state'], trace: request.headers['x_trace_id'], body: Buffer.concat(chunks).toString() });
      if (request.method === 'POST') return void response.writeHead(200).end();
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: '1', state: answer, risk_level: 20 }));
    });
    await new Promise<void>((resolve) => carrier.listen(0, resolve));
    app = await startApp(await render(), ROOT, { ...VARIABLES, CARRIER_URL: `http://host.docker.internal:${(carrier.address() as AddressInfo).port}` }, fillController);
  }, 600_000);

  beforeEach(() => {
    calls = [];
    answer = 'in-transit';
  });

  afterAll(() => {
    stopApp(app);
    carrier?.close();
  }, CLEANUP_MS);

  const send = async (method: string, path: string, body?: string | URLSearchParams, headers: Record<string, string> = {}) => {
    const response = await fetch(`${app.base}${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
    return { status: response.status, type: response.headers.get('content-type'), body: (await response.json()) as unknown };
  };
  const sendJson = (body: unknown) => send('POST', '/shipments', JSON.stringify(body), { 'content-type': 'application/json' });
  const REFUSED = { status: 400, type: 'application/problem+json', body: { status: 400, title: 'Bad Request' } };

  it('reads and writes the values of the model in a body', async () => {
    const shipment = { id: '1', state: 'über "7"/5', risk_level: 10, past: ['in-transit', 'DONE'] };
    expect(await sendJson(shipment)).toMatchObject({ status: 200, body: shipment });
    expect(await sendJson({ id: '1', state: 'DONE', risk_level: null })).toMatchObject({ status: 200, body: { state: 'DONE', risk_level: null } });
  });

  it('refuses any other value in a body', async () => {
    // The name of a constant, its index as a number and as text, nothing, spaces and another case.
    for (const value of ['IN_TRANSIT', 0, '0', '', ' in-transit ', 'In-Transit', ['DONE'], true, {}]) expect({ value, ...(await sendJson({ id: '1', state: value })) }).toMatchObject({ value, ...REFUSED });
    for (const value of [0, 1, 11, 10.5, 'LOW', '']) expect({ value, ...(await sendJson({ id: '1', state: 'DONE', risk_level: value })) }).toMatchObject({ value, ...REFUSED });
    expect(await sendJson({ id: '1', state: 'DONE', past: ['DONE', 'gone'] })).toMatchObject(REFUSED);
    expect(await sendJson({ id: '1' })).toMatchObject(REFUSED);
  });

  it('reads a query by the names and values of the model', async () => {
    expect(await send('GET', '/shipments?state=DONE&any_of=in-transit&any_of=DONE&level=20&page_size=12')).toMatchObject({ status: 200, body: { state: 'DONE', any_of: ['in-transit', 'DONE'], level: 20, page_size: '12' } });
    expect(await send('GET', '/shipments')).toMatchObject({ status: 200, body: { state: null, any_of: null, level: null, page_size: null } });
    // Not among the values the field allows, no value of the enum, and a rule of another field.
    for (const query of [`state=${encodeURIComponent('über "7"/5')}`, 'state=IN_TRANSIT', 'state=', 'any_of=DONE&any_of=no', 'level=0', 'level=HIGH', 'page_size=1234', 'other=1', 'state=DONE&pageSize=1', 'state.x.y=1&other.x=1']) {
      expect({ query, ...(await send('GET', `/shipments?${query}`)) }).toMatchObject({ query, ...REFUSED });
    }
  });

  it('reads a path, headers and a form the same way', async () => {
    expect(await send('GET', '/states/DONE')).toMatchObject({ status: 200, body: { state: 'DONE', name: 'IN_TRANSIT_2' } });
    expect(await send('GET', '/states/IN_TRANSIT')).toMatchObject(REFUSED);

    expect(await send('PUT', '/traces', undefined, { 'x_state': 'DONE', 'x_trace_id': 'abcde' })).toMatchObject({ status: 200, body: ['DONE', 'abcde'] });
    expect(await send('PUT', '/traces', undefined, { 'x_state': 'DONE' })).toMatchObject({ status: 200, body: ['DONE', null] });
    // A query must not stand in for a header.
    for (const [path, headers] of [['/traces', { 'x_state': 'IN_TRANSIT' }], ['/traces', {}], ['/traces?x_state=DONE&xState=DONE', {}], ['/traces', { 'x_state': 'DONE', 'x_trace_id': 'abcdef' }]] as const) {
      expect({ path, headers, ...(await send('PUT', path, undefined, headers as Record<string, string>)) }).toMatchObject({ path, headers, ...REFUSED });
    }

    expect(await send('PUT', '/labels', new URLSearchParams({ print_size: 'A4', label_state: 'in-transit' }))).toMatchObject({ status: 200, body: { print_size: 'A4', label_state: 'in-transit' } });
    expect(await send('PUT', '/labels', new URLSearchParams({ print_size: 'A4', 'lines[0].line_text': 'a' }))).toMatchObject({ status: 200, body: { print_size: 'A4', lines: [{ line_text: 'a' }] } });
    for (const form of [{ print_size: 'A4', label_state: 'DONE_' }, { label_state: 'DONE' }, { print_size: 'A4', other: '1' }, { print_size: 'A4', 'lines[0].other': '1' }, { print_size: 'A4', 'lines[0].lineText': '1' }] as Record<string, string>[]) expect({ form, ...(await send('PUT', '/labels', new URLSearchParams(form))) }).toMatchObject({ form, ...REFUSED });
  });

  it('sends the values of the model to another service and reads its answer', async () => {
    expect(await send('POST', '/forward')).toMatchObject({ status: 200, body: { id: '1', state: 'in-transit', risk_level: 20 } });
    expect(calls).toEqual([
      { route: 'POST /labels', state: undefined, trace: undefined, body: new URLSearchParams({ print_size: 'A 4', label_state: 'über "7"/5' }).toString() },
      { route: 'PUT /parcels/%C3%BCber%20%227%22%2F5?state=in-transit&any_of=DONE&any_of=%C3%BCber%20%227%22%2F5&level=-1&page_size=2', state: 'DONE', trace: 't1', body: expect.any(String) },
    ]);
    expect(JSON.parse(calls[1]!.body)).toEqual({ id: '1', state: 'in-transit', risk_level: 10, past: ['über "7"/5'] });
    answer = 'gone';
    expect(await send('POST', '/forward')).toMatchObject({ status: 502, body: { status: 502, title: 'Bad Gateway' } });
  });

  it('reads the variables, and shows a secret in no text', async () => {
    const { body } = await send('GET', '/settings');
    expect(body).toEqual(['pigeon', 'k3y', 'Settings[ab=2, aBNo2=1, carrierKey=(secret), carrierName=pigeon, classValue=a, hashCodeValue=(secret)]']);
    expect(readLog(app)).not.toContain('k3y');
  });

  it('does not start without a variable, and names it', () => {
    const env = { ...VARIABLES, CARRIER_URL: 'http://localhost:9' };
    for (const value of [undefined, '']) {
      const started = runApp(app.folder, { ...env, CARRIER_NAME: value, CARRIER_KEY: value });
      expect(started.code).not.toBe(0);
      expect(started.text).toContain('CARRIER_NAME is not set');
      expect(started.text).toContain('CARRIER_KEY is not set');
      expect(started.text).not.toContain('CLASS is not set');
    }
    const other = runApp(app.folder, { ...env, CARRIER_NAME: '' });
    expect(other.code).not.toBe(0);
    expect(other.text).not.toContain('k3y');
  }, 120_000);

  it('takes a secret from a file', () => {
    mkdirSync(join(app.folder, 'secrets'));
    writeFileSync(join(app.folder, 'secrets/CARRIER_KEY'), 'from-file\n');
    // Without CLASS the start ends in an error that shows whether the key was found.
    const started = runApp(app.folder, { ...VARIABLES, CARRIER_KEY: undefined, CLASS: undefined, CARRIER_URL: 'http://localhost:9', SECRETS_DIR: '/src/secrets' });
    expect(started.text).toContain('CLASS is not set');
    expect(started.text).not.toMatch(/CARRIER_KEY is not set|from-file/);
  }, 120_000);
});
