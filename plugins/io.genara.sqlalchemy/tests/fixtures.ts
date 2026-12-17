import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { type LoadedPlugin } from '@genara-io/engine';
import { stubSpec, withDatabase, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import type { ProjectSpecification } from '@genara-io/model';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import pydanticManifest from 'io.genara.pydantic/plugin.json';
import pydanticModule from 'io.genara.pydantic/src/apply';
import fastapiManifest from 'io.genara.fastapi/plugin.json';
import fastapiModule from 'io.genara.fastapi/src/apply';
import postgresqlManifest from 'io.genara.postgresql/plugin.json';
import postgresqlModule from 'io.genara.postgresql/src/apply';
import { ENUMS, TABLES } from './tables';

export { EDGE_ENUMS, EDGE_TABLES, ENUMS, TABLES } from './tables';

export const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

export const plugins = (): LoadedPlugin[] => [
  { manifest: load(pydanticManifest), module: pydanticModule },
  { manifest: load(fastapiManifest), module: fastapiModule },
  { manifest: load(postgresqlManifest), module: postgresqlModule },
  { manifest: load(manifestJson), module },
];

export const SPEC = {
  ...withDatabase(MINI_SPEC, 'svc-api', 'orders'),
  tables: TABLES,
  enums: ENUMS,
} as unknown as ProjectSpecification;

export const stack = (specData: ProjectSpecification = SPEC): StackInput => ({
  plugins: plugins(),
  services: Object.keys((specData as unknown as { services: object }).services).map((id) => ({ id })),
  spec: stubSpec(),
  specData,
});
