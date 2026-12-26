import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { withEvents } from './flows.test';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// The services the framework plugin renders in this test: its own scope in the spec.
const scoped = (spec: unknown, serviceIds: string[]): never =>
  ({ ...(spec as object), plugins: [{ id: 'genara/nestjs', version: '0.2.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds }] }) as never;

const stack = (): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest, module },
  ],
  services: [],
  spec: stubSpec(),
  specData: scoped(withEvents(), ['svc-audit']),
});

const SERVICE = 'services/audit-api';

describe('genara/kafka', () => {
  it('writes the service with the topics of its connections, registers it, adds the client and documents the env', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const service = store.read(`${SERVICE}/src/kafka.service.ts`)!;
    expect(service).toContain('export const PUBLISHED_TOPICS = ["audit.logged"] as const;');
    expect(service).toContain('export const CONSUMED_TOPICS = ["invoice.created"] as const;');
    expect(service).toContain("import { KafkaJS } from '@confluentinc/kafka-javascript';");
    expect(service).toContain('await this.consumer.subscribe({ topics: [...CONSUMED_TOPICS] });');
    expect(() => new Bun.Transpiler({ loader: 'ts' }).transformSync(service)).not.toThrow();

    const appModule = store.read(`${SERVICE}/src/app.module.ts`)!;
    expect(appModule).toContain("import { KafkaService } from './kafka.service';");
    expect(appModule).toMatch(/providers: \[[^\]]*KafkaService/);

    const pkg = JSON.parse(store.read(`${SERVICE}/package.json`)!) as { dependencies: Record<string, string> };
    expect(pkg.dependencies['@confluentinc/kafka-javascript']).toMatch(/^\^1\./);

    const env = store.read(`${SERVICE}/.env-example`)!;
    expect(env).toContain('KAFKA_BROKERS=localhost:9092');
    expect(env).toContain('KAFKA_GROUP_ID=audit-api');
  });

  it('writes nothing for a service no event arrow touches', async () => {
    const store = new MemoryStore();
    const input = stack();
    input.services = [{ id: 'svc-api' }];
    input.specData = { ...withEvents(), events: {}, connections: {} } as never;
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);

    expect(store.list().some((path) => path.includes('kafka'))).toBe(false);
    expect(store.read('services/billing-api/.env-example')).not.toContain('KAFKA');
    expect(store.read('services/billing-api/src/app.module.ts')).not.toContain('Kafka');
  });

  it('does not duplicate the env block or the registration on a second run', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    await runStack(store, stack());

    expect(store.read(`${SERVICE}/.env-example`)!.split('# Kafka (genara/kafka)').length).toBe(2);
    expect(store.read(`${SERVICE}/src/app.module.ts`)!.split('KafkaService').length - 1).toBeLessThanOrEqual(3);
  });

  it('is reproducible', async () => {
    await assertDeterministic(stack());
  });
});
