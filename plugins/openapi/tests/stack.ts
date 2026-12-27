import { expect } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2, type PluginModule } from '@genara-io/plugin-sdk';
import { runStack, type StackInput, stubSpec } from '@genara-io/plugin-testing';
import validatorManifest from '@genara/class-validator/plugin.json';
import validatorModule from '@genara/class-validator/src/apply';
import fastapiManifest from '@genara/fastapi/plugin.json';
import fastapiModule from '@genara/fastapi/src/apply';
import nestManifest from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import pydanticManifest from '@genara/pydantic/plugin.json';
import pydanticModule from '@genara/pydantic/src/apply';
import spireManifest from '@genara/spire/plugin.json';
import spireModule from '@genara/spire/src/apply';
import springManifest from '@genara/spring-boot/plugin.json';
import springModule from '@genara/spring-boot/src/apply';
import swaggerManifest from '@genara/swagger/plugin.json';
import swaggerModule from '@genara/swagger/src/apply';
import openapiManifest from '../plugin.json';
import openapiModule from '../src/apply';

const load = (raw: unknown, module: PluginModule) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return { manifest: parsed.manifest, module };
};

export const OPENAPI = load(openapiManifest, openapiModule);
export const SWAGGER = load(swaggerManifest, swaggerModule);
export const SPIRE = load(spireManifest, spireModule);
export const NEST = [load(validatorManifest, validatorModule), load(nestManifest, nestModule)];
export const FASTAPI = [load(pydanticManifest, pydanticModule), load(fastapiManifest, fastapiModule)];
export const SPRING_BOOT = [load(springManifest, springModule)];

export const buildStack = (plugins: StackInput['plugins'], specData: NonNullable<StackInput['specData']>): StackInput => ({
  plugins,
  services: Object.keys(specData.services ?? {}).map((id) => ({ id })),
  spec: stubSpec(),
  specData: {
    ...specData,
    plugins: plugins.map(({ manifest }) => ({ id: manifest.id, version: manifest.version, enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] })),
  } as never,
});

/** Renders a project and returns its files and what the plugins said. */
export async function render(plugins: StackInput['plugins'], specData: NonNullable<StackInput['specData']>): Promise<{ store: MemoryStore; log: string[] }> {
  const store = new MemoryStore();
  const result = await runStack(store, buildStack(plugins, specData));
  expect(result.errors).toEqual([]);
  return { store, log: Object.values(result.reports).flatMap((report) => report.log) };
}
