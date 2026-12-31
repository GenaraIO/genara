import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore, type LoadedPlugin } from '@genara-io/engine';
import { runStack, stubSpec } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

async function render(specData: unknown = MINI_SPEC): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, {
    plugins: [
      { manifest: load(manifestJson), module },
    ],
    services: [{ id: 'svc-api' }],
    spec: stubSpec(),
    specData: specData as never,
  });
  expect(result.errors).toEqual([]);
  return store;
}

// A stand-in for the framework plugin: only its id matters to the overlap check.
const nestDouble = (): LoadedPlugin => {
  const parsed = parseManifestV2({ manifestVersion: 2, id: 'genara/nestjs', version: '0.2.0', displayName: 'Nest', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', appliesTo: ['service'] });
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return { manifest: parsed.manifest, module: { apply: async () => {} } };
};

const ROOT = 'services/billing-api';
const SOURCES = `${ROOT}/src/main/java/app/billingapi`;

describe('genara/spring-boot', () => {
  it('writes the Maven build, the application, one controller and a record per type the endpoints use', async () => {
    const store = await render();
    const files = store.list().filter((path) => path.startsWith(`${ROOT}/`)).sort();
    expect(files).toContain(`${ROOT}/pom.xml`);
    expect(files).toContain(`${SOURCES}/BillingApiApplication.java`);
    expect(files).toContain(`${SOURCES}/web/BillingApiController.java`);
    expect(files).toContain(`${SOURCES}/model/Invoice.java`);
    expect(files).toContain(`${SOURCES}/model/Customer.java`);
    expect(files).toContain(`${ROOT}/src/main/resources/application.yml`);
  });

  it('maps each endpoint to an empty method with its route, and imports only what they name', async () => {
    const controller = (await render()).read(`${SOURCES}/web/BillingApiController.java`)!;
    expect(controller.match(/@(Get|Post)Mapping\(.*\)/g)).toHaveLength(3);
    expect(controller).toContain('  public void listInvoices() {\n  }\n');
    expect(controller).not.toMatch(/ResponseStatusException|HttpStatus|BigDecimal|java\.util/);
    expect(controller).toContain('import jakarta.validation.Valid;');
  });

  it('returns the Java type of a predefined response, as a list too, and null until the logic is written', async () => {
    const spec = structuredClone(MINI_SPEC) as unknown as { endpoints: Record<string, Record<string, unknown>>; endpointResponseDataTypeAssociations: Record<string, unknown> };
    const [endpointId] = Object.keys(spec.endpoints);
    spec.endpointResponseDataTypeAssociations = {
      'r-1': { endpointId, dataTypeId: 'dt-string', httpStatusCode: 200, isArray: true },
    };
    const controller = (await render(spec as never)).read(`${SOURCES}/web/BillingApiController.java`)!;
    expect(controller).toMatch(/ {2}public List<String> \w+\(.*\) \{\n {4}return null;\n {2}\}/);
    expect(controller.match(/return null;/g)).toHaveLength(1);
  });

  it('returns void for a success response without a data type: it answers without a body', async () => {
    const spec = structuredClone(MINI_SPEC) as unknown as { endpoints: Record<string, Record<string, unknown>>; endpointResponseDataTypeAssociations: Record<string, unknown> };
    const [endpointId] = Object.keys(spec.endpoints);
    spec.endpointResponseDataTypeAssociations = { 'r-1': { endpointId, httpStatusCode: 204 } };
    const controller = (await render(spec as never)).read(`${SOURCES}/web/BillingApiController.java`)!;
    expect(controller).toContain(' void ');
  });

  it('builds target/app.jar, the file the Java container copies', async () => {
    expect((await render()).read(`${ROOT}/pom.xml`)).toContain('<finalName>app</finalName>');
  });

  it('puts each constraint where Bean Validation can check it: on the element of a list, never on a type it cannot read', async () => {
    const spec = structuredClone(MINI_SPEC) as unknown as { dataTypes: Record<string, unknown>; fields: Record<string, Record<string, unknown>> };
    const stamps = { createdAt: 'x', updatedAt: 'x' };
    spec.dataTypes['dt-integer'] = { ...stamps, id: 'dt-integer', name: 'INTEGER', isPredefined: true };
    spec.fields['f-2']!.constraints = { maxLength: 3, minimum: 0 };
    spec.fields['f-5']!.constraints = { pattern: '^x$' };
    Object.assign(spec.fields, {
      'g-1': { ...stamps, id: 'g-1', name: 'customer', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-customer', isRequired: true },
      'g-2': { ...stamps, id: 'g-2', name: 'emails', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-string', isRequired: true, isArray: true, constraints: { format: 'email', maxLength: 20 } },
      'g-3': { ...stamps, id: 'g-3', name: 'ref', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-string', isRequired: false, constraints: { format: 'uuid', pattern: '^[0-9a-f-]+$' } },
      'g-4': { ...stamps, id: 'g-4', name: 'count', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-integer', isRequired: false, constraints: { minimum: 1, maximum: 10, maxLength: 5 } },
      'g-5': { ...stamps, id: 'g-5', name: 'contacts', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-customer', isRequired: false, isArray: true },
    });
    const store = await render(spec);
    const invoice = store.read(`${SOURCES}/model/Invoice.java`)!;
    expect(invoice).toContain('    @NotNull @DecimalMin("0") BigDecimal amount,');
    expect(invoice).toContain('    @NotNull @Valid Customer customer,');
    expect(invoice).toContain('    @NotNull List<@Email @Size(max = 20) String> emails,');
    expect(invoice).toContain('    UUID ref,');
    expect(invoice).toContain('    @DecimalMin("1") @DecimalMax("10") Integer count,');
    expect(invoice).toContain('    List<@Valid Customer> contacts) {}');
    expect(store.read(`${SOURCES}/model/Customer.java`)).toContain('    @NotNull Boolean active) {}');
  });

  it('writes into the folder the Dockerfile and compose use: the service name as it is', async () => {
    const spec = structuredClone(MINI_SPEC) as unknown as { services: Record<string, Record<string, unknown>> };
    spec.services['svc-api']!.name = 'Billing API';
    const store = await render(spec);
    expect(store.read('services/Billing API/pom.xml')).toContain('<artifactId>billing-api</artifactId>');
    expect(store.list().some((path) => path.startsWith('services/billing-api/'))).toBe(false);
  });

  it('refuses unknown JSON fields, keeps errors free of internals and leaves the API document to genara/openapi', async () => {
    const yaml = (await render()).read(`${ROOT}/src/main/resources/application.yml`)!;
    expect(yaml).toContain('server:\n  address: ${HOST:}\n  port: ${PORT:8080}\n');
    expect(yaml).toContain('    deserialization:\n      fail-on-unknown-properties: true\n      accept-float-as-int: false\n');
    expect(yaml).toContain('    include-stacktrace: never\n    include-message: never\n');
    const store = await render();
    for (const path of store.list()) expect(store.read(path)).not.toMatch(/springdoc|swagger/i);
  });

  it('keeps a lone carriage return out of the env example and the Javadoc', async () => {
    const spec = structuredClone(MINI_SPEC) as unknown as Record<string, Record<string, Record<string, unknown>>>;
    spec.services!['svc-api']!.description = 'one\rSystem.exit(1);';
    spec.variables = { v: { createdAt: 'x', updatedAt: 'x', id: 'v', name: 'apiUrl', description: 'url\rINJECTED=1', value: 'a\rb' } };
    spec.variableServiceAssociations = { a: { createdAt: 'x', updatedAt: 'x', id: 'a', serviceId: 'svc-api', variableId: 'v' } };
    const store = await render(spec);
    expect(store.read(`${SOURCES}/BillingApiApplication.java`)).toContain('/** one System.exit(1); */');
    expect(store.read(`${ROOT}/.env-example`)).toBe('# url\n# INJECTED=1\nAPI_URL="a\\nb"\n');
  });

  it('keeps a hostile description inside its comment', async () => {
    const spec = structuredClone(MINI_SPEC) as unknown as { services: Record<string, Record<string, unknown>> };
    spec.services['svc-api']!.description = 'end */ System.exit(1); /* \\u000a again';
    const application = (await render(spec)).read(`${SOURCES}/BillingApiApplication.java`)!;
    expect(application).toContain('/** end *\\/ System.exit(1); /* \\\\u000a again */');
  });
});

describe('genara/spring-boot next to genara/nestjs', () => {
  it('refuses a service that genara/nestjs renders as well', async () => {
    const result = await runStack(new MemoryStore(), {
      plugins: [
        { manifest: load(manifestJson), module },
        nestDouble(),
      ],
      services: [{ id: 'svc-api' }],
      spec: stubSpec(),
      specData: MINI_SPEC as never,
    });
    expect(JSON.stringify(result.errors)).toContain('is rendered by genara/nestjs too');
  });
});
