import { expect } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2, type PluginModule } from '@genara-io/plugin-sdk';
import { runStack, type StackInput, stubSpec } from '@genara-io/plugin-testing';
import composeManifest from '@genara/docker-compose/plugin.json';
import composeModule from '@genara/docker-compose/src/apply';
import envoyManifest from '@genara/envoy/plugin.json';
import envoyModule from '@genara/envoy/src/apply';
import fastapiManifest from '@genara/fastapi/plugin.json';
import fastapiModule from '@genara/fastapi/src/apply';
import helmManifest from '@genara/helm/plugin.json';
import helmModule from '@genara/helm/src/apply';
import nestManifest from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { buildClientSpec } from '@genara/nestjs/tests/client-fixture';
import nextManifest from '@genara/nextjs/plugin.json';
import nextModule from '@genara/nextjs/src/apply';
import pydanticManifest from '@genara/pydantic/plugin.json';
import pydanticModule from '@genara/pydantic/src/apply';
import springManifest from '@genara/spring-boot/plugin.json';
import springModule from '@genara/spring-boot/src/apply';
import spireManifest from '../plugin.json';
import spireModule from '../src/apply';

const load = (raw: unknown, module: PluginModule) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return { manifest: parsed.manifest, module };
};

export const NEST = load(nestManifest, nestModule);
export const FASTAPI = [load(pydanticManifest, pydanticModule), load(fastapiManifest, fastapiModule)];
export const SPRING_BOOT = load(springManifest, springModule);
export const NEXT = { ...load(nextManifest, nextModule), config: { options: { cliService: 'none' } } };
export const SPIRE = load(spireManifest, spireModule);
export const HELM = load(helmManifest, helmModule);
export const DEPLOYMENT = [HELM, load(envoyManifest, envoyModule), { ...load(composeManifest, composeModule), config: { options: { acknowledgeDowngrade: true } } }];

export const buildStack = (plugins: StackInput['plugins'], specData: StackInput['specData'] = buildClientSpec()): StackInput => ({
  plugins,
  services: Object.keys(specData.services ?? {}).map((id) => ({ id })),
  spec: stubSpec(),
  specData: {
    ...specData,
    plugins: plugins.map(({ manifest }) => ({ id: manifest.id, version: manifest.version, enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] })),
  } as never,
});

export const readLog = async (plugins: StackInput['plugins'], specData?: StackInput['specData']): Promise<string> =>
  Object.values((await runStack(new MemoryStore(), buildStack(plugins, specData))).reports).flatMap((report) => report.log).join('\n');

/** The lines that ask for variables of the tokens a service gets for others. */
export const readTokenWarnings = async (plugins: StackInput['plugins'], specData: StackInput['specData']): Promise<string[]> =>
  // A warning on `Billing Service` that says what its tokens for other services need.
  (await readLog(plugins, specData)).split('\n').filter((line) => /^warn: Billing Service: .*gets its tokens/.test(line));

export async function render(plugins: StackInput['plugins'], specData?: StackInput['specData']): Promise<MemoryStore> {
  const store = new MemoryStore();
  expect((await runStack(store, buildStack(plugins, specData))).errors).toEqual([]);
  return store;
}
