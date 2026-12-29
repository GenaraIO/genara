import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { buildClientSpec } from '@genara/nestjs/tests/client-fixture';
import { threeServiceSpec } from '@genara/nestjs/tests/fixture';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// The customer type opts into the zod declaration style; invoice keeps the template default.
const specData = structuredClone(MINI_SPEC) as ProjectSpecification;
(specData.dataTypes['dt-customer'] as { declarationStyle?: string }).declarationStyle = 'zod';

const stack = (): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest, module },
  ],
  services: [],
  spec: stubSpec(),
  specData,
});

describe('genara/zod', () => {
  it('names a field in the answer as the model does where the schema has its own name', async () => {
    const store = new MemoryStore();
    const spec = structuredClone(specData);
    Object.values(spec.fields).find(({ parentDataTypeId }) => parentDataTypeId === 'dt-customer')!.name = 'constructor';
    expect((await runStack(store, { ...stack(), specData: spec })).errors).toEqual([]);
    expect(store.read('services/billing-api/src/dto/customer.dto.ts')).toContain('constructor_: z.string(),');
    const pipe = store.read('services/billing-api/src/pipes/schema-validation.pipe.ts')!;
    expect(pipe).toContain("import { toModelName } from '../utils/field-names';");
    expect(pipe).toContain('path.map((part) => toModelName(String(part)))');
  });

  it('a data type with declarationStyle zod renders as a zod schema', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const dto = store.read('services/billing-api/src/dto/customer.dto.ts')!;
    expect(dto).toContain("import { z } from 'zod';");
    expect(dto).toContain('export const customerSchema = z.object({');
    expect(dto).toContain('displayName: z.string(),');
    expect(dto).toContain('export type Customer = z.infer<typeof customerSchema>;');

    // The other type keeps the template default (class-validator classes).
    expect(store.read('services/billing-api/src/dto/invoice.dto.ts')).toContain('export class Invoice {');
  });

  it('reads the answer of another service with the schema of its type', async () => {
    const spec = buildClientSpec((entry) => void ((entry.dataTypes['dt-shipment'] as { declarationStyle?: string }).declarationStyle = 'zod'));
    const store = new MemoryStore();
    expect((await runStack(store, { ...stack(), specData: spec })).errors).toEqual([]);
    const client = store.read('services/Billing Service/src/service-clients/orders.client.ts')!;
    expect(client).toContain('return readSchema(shipmentSchema, answer);');
    expect(client).toContain('return readSchemaList(shipmentSchema, answer);');
    expect(store.read('services/Billing Service/src/service-clients/call-service.ts')).not.toContain('class-transformer');
  });

  it('a schema style brings the validation pipe with it', async () => {
    // Since 2026-08-26 genara/nestjs-service writes this file itself instead of harvesting it
    // from the template, under the same condition. This is the only suite that reaches that branch:
    // MINI_SPEC alone has no schema-style type, so neither the parity proof nor nestjs-service's own
    // tests ever render the pipe.
    const store = new MemoryStore();
    await runStack(store, stack());

    const pipe = store.read('services/billing-api/src/pipes/schema-validation.pipe.ts');
    expect(pipe).toContain('export class SchemaValidationPipe');
    expect(pipe).not.toContain("from 'zod'");

    // And the controller reaches for it — a pipe nobody instantiates would validate nothing.
    expect(store.read('services/billing-api/src/customers/customers.controller.ts')).toContain(
      'new SchemaValidationPipe(customerSchema)',
    );
    // The type is inferred, so a plain import of it in a decorated signature fails the build (TS1272).
    expect(store.read('services/billing-api/src/customers/customers.controller.ts')).toContain("import type { Customer } from '../dto/customer.dto';");
  });

  it('adds the zod dependency', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.dependencies.zod).toBe('^4.4.3');
  });

  it('the stack refuses a declarationStyle no installed plugin provides', async () => {
    const withoutZod: StackInput = { ...stack(), plugins: stack().plugins.slice(0, 1) };
    const store = new MemoryStore();
    const result = await runStack(store, withoutZod);
    expect(result.errors.some((error) => error.includes('declaration style "zod"'))).toBe(true);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});

describe('genara/zod next to groups of services', () => {
  const withGroups = (groups: { name: string; serviceIds: string[] }[], scope: string[] = []) => {
    const spec = structuredClone(threeServiceSpec());
    delete (spec.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
    return {
      ...spec,
      workloads: workloadsOf(groups),
      plugins: [
        { id: 'genara/nestjs', version: '0.1.0', configuration: { options: {}, rules: {} } },
        { id: 'genara/zod', version: '1.18.0', configuration: { options: {}, rules: {} }, ...(scope.length > 0 ? { appliesTo: scope.map((id) => ({ type: 'service', id })) } : {}) },
      ],
    } as never as ProjectSpecification;
  };
  const render = async (specData: ProjectSpecification) => {
    const store = new MemoryStore();
    const result = await runStack(store, { ...stack(), specData });
    expect(result.errors).toEqual([]);
    return store;
  };
  const dependsOnZod = (store: MemoryStore, path: string): boolean => path !== '' && Boolean(JSON.parse(store.read(path) ?? '{}').dependencies?.zod);

  it('adds zod to the package of every app: a group once, the others on their own', async () => {
    const store = await render(withGroups([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }]));
    expect(dependsOnZod(store, 'services/core/package.json')).toBe(true);
    expect(dependsOnZod(store, 'services/web-frontend/package.json')).toBe(true);
    expect(store.read('services/billing-api/package.json')).toBeNull();
  });

  it('adds zod to the package of services/<group> also when one group holds every service', async () => {
    const store = await render(withGroups([{ name: 'app', serviceIds: ['svc-api', 'svc-report', 'svc-web'] }]));
    expect(dependsOnZod(store, 'services/app/package.json')).toBe(true);
    expect(store.read('package.json')).toBeNull();
  });

  it('leaves the apps outside its scope alone', async () => {
    const store = await render(withGroups([], ['svc-web']));
    expect(dependsOnZod(store, 'services/web-frontend/package.json')).toBe(true);
    expect(dependsOnZod(store, 'services/billing-api/package.json')).toBe(false);
  });
});

