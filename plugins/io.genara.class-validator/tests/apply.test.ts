import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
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
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// One type asks for the style explicitly — the resolver must find it in THIS plugin's manifest
// instead of falling back to the template default.
const specData = structuredClone(MINI_SPEC) as ProjectSpecification;
(specData.dataTypes['dt-invoice'] as { declarationStyle?: string }).declarationStyle = 'class-validator';

const stack = (): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest, module },
  ],
  services: [],
  spec: stubSpec(),
  specData,
});

describe('genara/class-validator', () => {
  it('a data type with the explicit style renders as a decorated class', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const dto = store.read('services/billing-api/src/dto/invoice.dto.ts')!;
    expect(dto).toContain('export class Invoice {');
    expect(dto).toContain('@IsString()');
    expect(dto).toContain('invoiceNumber: string;');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});
