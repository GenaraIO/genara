import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  type StackInput,
} from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { type Issuer, startIssuer } from '../../nestjs/tests/access-cases';
import { buildAccessSpec } from '../../nestjs/tests/access-fixture';
import { type RunningApp, startApp } from '../../nestjs/tests/running-app';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// Responses as the decorators need them: a list, a scalar, a response-only type, and a route with none.
const RESPONSE_SPEC = {
  ...MINI_SPEC,
  dataTypes: { ...MINI_SPEC.dataTypes, 'dt-receipt': { ...MINI_SPEC.dataTypes['dt-invoice']!, id: 'dt-receipt', name: 'Receipt' } },
  fields: { ...MINI_SPEC.fields, 'f-r': { ...MINI_SPEC.fields['f-1']!, id: 'f-r', parentDataTypeId: 'dt-receipt' } },
  endpointResponseDataTypeAssociations: {
    'r-1': { endpointId: 'e-1', dataTypeId: 'dt-invoice', httpStatusCode: 200, isArray: true },
    'r-2': { endpointId: 'e-1', dataTypeId: 'dt-string', httpStatusCode: 404 },
    'r-3': { endpointId: 'e-2', dataTypeId: 'dt-receipt', httpStatusCode: 201 },
  },
} as unknown as typeof MINI_SPEC;

const stack = (config?: { options: Record<string, boolean> }, specData: typeof MINI_SPEC = MINI_SPEC): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest, module, ...(config ? { config } : {}) },
  ],
  services: [],
  spec: stubSpec(),
  specData,
});

const MAIN = 'services/billing-api/src/main.ts';
const CONTROLLER = 'services/billing-api/src/invoices/invoices.controller.ts';

describe('genara/swagger', () => {
  it('writes the setup file with a document built from the spec', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const setup = store.read('services/billing-api/src/swagger.ts')!;
    expect(setup).toContain("import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';");
    expect(setup).toContain('.setTitle("billing-api")');
    expect(setup).toContain('SwaggerModule.setup(SWAGGER_PATH, app,');
    expect(setup).toContain('ui: true');
  });

  it('shows the name of the model where the class has its own', async () => {
    const store = new MemoryStore();
    const own = { ...MINI_SPEC.fields['f-1']!, name: 'constructor' };
    await runStack(store, stack(undefined, { ...MINI_SPEC, fields: { ...MINI_SPEC.fields, 'f-1': own } } as typeof MINI_SPEC));
    expect(store.read('services/billing-api/src/swagger.ts')).toContain('.replace(/"(constructor)_"/g, \'"$1"\')');
  });

  it('weaves setupSwagger(app) into main.ts before app.listen', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    const main = store.read(MAIN)!;
    expect(main).toContain("import { setupSwagger } from './swagger';");
    expect(main.indexOf('setupSwagger(app);')).toBeGreaterThan(-1);
    expect(main.indexOf('setupSwagger(app);')).toBeLessThan(main.indexOf('app.listen('));
  });

  /** The idempotence the Tier-4 gate turns on: the call must never be stacked twice. */
  it('inserts the bootstrap call exactly once', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const main = store.read(MAIN)!;
    expect(main.split('setupSwagger(app)').length - 1).toBe(1);

    // Second run over the SAME store — the sync path, not a fresh render.
    await runStack(store, stack());
    expect(store.read(MAIN)!.split('setupSwagger(app)').length - 1).toBe(1);
  });

  it('adds the @nestjs/swagger dependency', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.dependencies['@nestjs/swagger']).toBe('^12.1.1');
  });

  it('exposeUi=false keeps the document and drops the browser page', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ options: { exposeUi: false } }));
    expect(store.read('services/billing-api/src/swagger.ts')).toContain('ui: false');
  });

  it('names every route by its spec name and declares each response', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(undefined, RESPONSE_SPEC));
    expect(result.errors).toEqual([]);

    const controller = store.read(CONTROLLER)!;
    expect(controller).toContain(
      [
        '@ApiOperation({ operationId: "listInvoices" })',
        '@ApiResponse({ status: 200, type: [Invoice] })',
        '@ApiResponse({ status: 404, type: String })',
        "@Get('/invoices')",
      ].join('\n  '),
    );
    expect(controller).toContain(`@ApiOperation({ operationId: "createInvoice" })\n  @ApiResponse({ status: 201, type: Receipt })\n  @Post('/invoices')`);
    expect(store.read(CONTROLLER.replaceAll('invoices', 'customers'))).toContain(`@ApiOperation({ operationId: "getCustomer" })\n  @Get('/customers/:id')`);
    expect(controller).toContain("import { ApiOperation, ApiResponse } from '@nestjs/swagger';");
    expect(controller).toContain("import { Receipt } from '../dto/receipt.dto';");
  });

  it('decorates each route once, also on a second run over the same store', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(undefined, RESPONSE_SPEC));
    await runStack(store, stack(undefined, RESPONSE_SPEC));
    const controller = store.read(CONTROLLER)!;
    expect(controller.split('@ApiOperation(').length - 1).toBe(controller.split('return this.').length - 1);
    expect(controller.split('@ApiResponse(').length - 1).toBe(3);
    expect(controller.split("from '@nestjs/swagger'").length - 1).toBe(1);
  });

  it('without responses imports only ApiOperation', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const controller = store.read(CONTROLLER)!;
    expect(controller).toContain("import { ApiOperation } from '@nestjs/swagger';");
    expect(controller).not.toContain('@ApiResponse(');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
    await assertDeterministic(stack(undefined, RESPONSE_SPEC));
  });
});

describe('genara/swagger in an app with an access check', () => {
  const render = async (name: string): Promise<{ setup: string; controllers: string }> => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(undefined, buildAccessSpec() as typeof MINI_SPEC));
    expect(result.errors).toEqual([]);
    const root = `services/${name}/src/`;
    const controllers = store.list().filter((path) => path.startsWith(root) && path.endsWith('.controller.ts')).map((path) => store.read(path)!);
    return { setup: store.read(`${root}swagger.ts`)!, controllers: controllers.join('\n') };
  };

  it('lets the page send a token, and marks the routes that ask for one', async () => {
    const { setup, controllers } = await render('orders');
    expect(setup).toContain('    .addBearerAuth()\n    .build();');
    // Six of the seven routes of the fixture; the seventh is public.
    expect(controllers.match(/@ApiBearerAuth\(\)/g)).toHaveLength(6);
    // The public route: its decorators up to the method name hold no token.
    expect(/@ApiOperation\(\{ operationId: "listProducts" \}\)[\s\S]*?listProducts\(/.exec(controllers)![0]).not.toContain('ApiBearerAuth');
  });

  it('leaves an app without a check as it was', async () => {
    const { setup, controllers } = await render('catalog');
    expect(setup).not.toContain('addBearerAuth');
    expect(controllers).not.toContain('ApiBearerAuth');
  });
});

describe('the document of a running app', () => {
  // The script of the page holds the whole document; Express takes a path in any case and with two slashes.
  const DOCUMENT = ['/docs-json', '/docs-yaml', '/docs/swagger-ui-init.js', '/DOCS-JSON', '//docs-json'];
  let issuer: Issuer;
  let checked: RunningApp;
  let open: RunningApp;

  beforeAll(async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack(undefined, buildAccessSpec() as typeof MINI_SPEC))).errors).toEqual([]);
    issuer = await startIssuer();
    [checked, open] = await Promise.all([startApp(store, 'orders', issuer.env), startApp(store, 'catalog', {})]);
  }, 60_000);
  afterAll(async () => {
    issuer?.stop();
    await Promise.all([checked?.stop(), open?.stop()]);
  });

  const read = async (app: RunningApp, token?: string) =>
    Promise.all(
      DOCUMENT.map(async (path) => {
        const answer = await fetch(app.base + path, { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
        return [answer.status, (await answer.text()).includes('operationId')];
      }),
    );
  const all = (status: number, isShown: boolean) => DOCUMENT.map(() => [status, isShown]);

  it('goes to a caller with a valid token only, by every way it leaves the app', async () => {
    expect(await read(checked)).toEqual(all(401, false));
    expect(await read(checked, 'no token')).toEqual(all(401, false));
    expect(await read(checked, issuer.tokens['user'])).toEqual(all(200, true));
  });

  it('goes to anyone in an app that checks no callers', async () => {
    expect(await read(open)).toEqual(all(200, true));
  });
});
