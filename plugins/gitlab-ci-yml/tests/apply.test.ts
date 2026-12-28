import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore, type LoadedPlugin } from '@genara-io/engine';
import {
  assertDeterministic,
  runStack,
  stubSpec,
  type StackInput,
} from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import fastapiManifestJson from '@genara/fastapi/plugin.json';
import postgresqlManifestJson from '@genara/postgresql/plugin.json';

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const manifest: PluginManifestV2 = parsed.manifest;

// The real framework manifests carry the runtime profiles; only their programs are stubbed.
const nestManifest = parseManifestV2({ ...nestManifestJson, dependencies: {}, ownedPaths: ['**'] });
if (!nestManifest.ok) throw new Error('test doubles invalid');

const fastapiManifest = parseManifestV2({ ...fastapiManifestJson, dependencies: {}, extends: {}, ownedPaths: ['**'] });
if (!fastapiManifest.ok) throw new Error('test doubles invalid');
const fastapiDouble: LoadedPlugin = { manifest: fastapiManifest.manifest, module: { apply: async () => {} } };

const nestDouble: LoadedPlugin = {
  manifest: nestManifest.manifest,
  module: {
    apply: async (ctx) => {
      const name = (ctx.specData.services ?? {})[ctx.serviceId!]?.name;
      await ctx.workspace.write(`services/${name}/package.json`, '{}\n');
    },
  },
};

const specData: Partial<ProjectSpecification> = {
  name: 'Billing',
  services: {
    s2: { name: 'worker' },
    s1: { name: 'billing-api' },
  } as ProjectSpecification['services'],
};

const stack = (withNest: boolean): StackInput => ({
  plugins: withNest
    ? [{ manifest, module }, nestDouble]
    : [{ manifest, module }],
  services: [{ id: 's1' }, { id: 's2' }],
  spec: stubSpec(),
  specData,
});

describe('genara/gitlab-ci-yml', () => {
  it('writes the root pipeline with one sorted trigger per service', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack(true));
    expect(result.errors).toEqual([]);

    const root = store.read('.gitlab-ci.yml')!;
    expect(root).toContain('billing-api:trigger:');
    expect(root).toContain('local: services/worker/.gitlab-ci.yml');
    expect(root.indexOf('billing-api:trigger:')).toBeLessThan(root.indexOf('worker:trigger:'));
    // One service per push: the trigger is gated on its own folder.
    expect(root).toContain('        - services/billing-api/**/*');
    expect(root.split('changes:').length - 1).toBe(2);
    expect(store.read('services/.gitlab-ci-service-base.yml')).toContain('.bun-install:');
    expect(store.read('services/.gitlab-ci-service-base.yml')).toContain('spec:\n  inputs:\n    unit:');
    expect(store.read('services/.gitlab-ci-service-base.yml')).not.toContain('.lint-ci:');
  });

  it('writes per-service pipelines only when the nestjs-service plugin is applied', async () => {
    const withNest = new MemoryStore();
    await runStack(withNest, stack(true));
    const service = withNest.read('services/billing-api/.gitlab-ci.yml')!;
    expect(service).toContain('default: billing-api');
    expect(service).toContain('"$[[ inputs.unit ]]:test":');
    expect(withNest.read('services/billing-api/.gitlab-ci.yml')).toContain('cd "$SERVICE_PATH"');

    const withoutNest = new MemoryStore();
    await runStack(withoutNest, stack(false));
    expect(withoutNest.read('services/billing-api/.gitlab-ci.yml')).toBeNull();
    expect(withoutNest.read('.gitlab-ci.yml')).not.toBeNull();
  });

  // A mixed project: the FastAPI installation's scope decides which service gets a Python job.
  it('gives a FastAPI service a Python test job, the others a bun one', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, {
      ...stack(true),
      plugins: [...stack(true).plugins, fastapiDouble],
      specData: {
        ...specData,
        plugins: [
          { id: 'genara/nestjs', version: '1.18.0', configuration: {}, appliesTo: [{ type: 'service', id: 's1' }] },
          { id: 'genara/fastapi', version: '1.2.0', configuration: {}, appliesTo: [{ type: 'service', id: 's2' }] },
        ],
      } as never,
    });
    expect(result.errors).toEqual([]);

    const python = store.read('services/worker/.gitlab-ci.yml')!;
    expect(python).toContain('image: python:3.13-slim-trixie@sha256:');
    expect(python).toContain('python -c "import app.main"');
    expect(python).toContain('SERVICE_PATH: services/worker\n\n"$[[ inputs.unit ]]:test":');
    expect(store.read('services/billing-api/.gitlab-ci.yml')).toContain('image: oven/bun:');
    // Each service installs through its own toolchain's shared step.
    expect(python).toContain('    - !reference [.pip-install, script]\n');
    expect(store.read('services/.gitlab-ci-service-base.yml')).toContain(
      '\n.bun-install:\n  script:\n    - bun install --frozen-lockfile\n\n.pip-install:\n  script:\n    - pip install --no-cache-dir -r requirements.txt\n',
    );
  });

  it('writes a Python job without nestjs-service, from the installation alone', async () => {
    const store = new MemoryStore();
    await runStack(store, {
      ...stack(false),
      plugins: [...stack(false).plugins, fastapiDouble],
      specData: {
        ...specData,
        plugins: [
          { id: 'genara/fastapi', version: '1.2.0', configuration: {} },
        ],
      } as never,
    });
    expect(store.read('services/billing-api/.gitlab-ci.yml')).toContain('pip install');
    expect(store.read('services/worker/.gitlab-ci.yml')).toContain('pip install');
  });

  it('renders the bun test job from the NestJS profile, line for line', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(true));
    expect(store.read('services/billing-api/.gitlab-ci.yml')).toBe(`spec:
  inputs:
    unit:
      default: billing-api
---

include:
  - local: 'services/.gitlab-ci-service-base.yml'
    inputs:
      unit: $[[ inputs.unit ]]

variables:
  SERVICE_NAME: $[[ inputs.unit ]]
  SERVICE_PATH: services/billing-api

"$[[ inputs.unit ]]:test":
  stage: test
  image: oven/bun:1.3.14
  before_script:
    - cd "$SERVICE_PATH"
  script:
    - !reference [.bun-install, script]
    - bun test --isolate --coverage --reporter=junit --reporter-outfile=junit-unit.xml src/
  coverage: '/All files\\s*\\|\\s*[\\d.]+\\s*\\|\\s*([\\d.]+)/'
  artifacts:
    when: always
    reports:
      junit:
        - "$SERVICE_PATH/junit-unit.xml"
`);
  });

  it('refuses two framework plugins that install the same toolchain differently', async () => {
    const toolchain = fastapiManifest.manifest.contributes.runtime!.toolchain!;
    const other = parseManifestV2({
      ...fastapiManifest.manifest,
      id: 'genara/django-service',
      contributes: { runtime: { ...fastapiManifest.manifest.contributes.runtime, toolchain: { ...toolchain, install: ['pip install -e .'] } } },
    });
    if (!other.ok) throw new Error(other.errors.join('\n'));
    const result = await runStack(new MemoryStore(), {
      ...stack(false),
      plugins: [...stack(false).plugins, fastapiDouble, { manifest: other.manifest, module: { apply: async () => {} } }],
      specData: {
        ...specData,
        plugins: [
          { id: 'genara/fastapi', version: '1.2.0', configuration: {}, appliesTo: [{ type: 'service', id: 's1' }] },
          { id: 'genara/django-service', version: '1.2.0', configuration: {}, appliesTo: [{ type: 'service', id: 's2' }] },
        ],
      } as never,
    });
    expect(result.errors.join('\n')).toContain('toolchain "pip" is installed differently by');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(true));
  });

  it('rewrites the root pipeline when the service list changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(true));
    store.write('.gitlab-ci.yml', '# hand-edited\n');

    await runStack(store, {
      ...stack(true),
      specData: {
        ...specData,
        services: { ...specData.services, s3: { name: 'reporting' } },
      } as never,
    });

    const root = store.read('.gitlab-ci.yml')!;
    expect(root).not.toBe('# hand-edited\n');
    expect(root).toContain('reporting:trigger:');
  });

  it('adds one trigger per physical database when genara/postgresql is in the stack', async () => {
    const databasesDouble = parseManifestV2({ ...nestManifest.manifest, id: 'genara/postgresql', target: 'project', appliesTo: ['database'], contributes: { databaseLayout: { kinds: ['relational'] } } });
    if (!databasesDouble.ok) throw new Error('test double invalid');
    const withTables = { ...specData, connections: {}, endpoints: {}, functions: {}, databases: { d1: { name: 'billingdb' } } } as never;
    const store = new MemoryStore();
    const result = await runStack(store, {
      ...stack(true),
      plugins: [...stack(true).plugins, { manifest: databasesDouble.manifest, module: { apply: async () => {} } }],
      specData: withTables,
    });
    expect(result.errors).toEqual([]);

    const root = store.read('.gitlab-ci.yml')!;
    expect(root).toContain('billingdb-database:trigger:');
    expect(root).toContain('        - databases/billingdb/**/*');
    expect(root).toContain('      - local: databases/billingdb/.gitlab-ci.yml');
  });

  it('triggers a group of genara/postgresql once and each database of genara/mongodb', async () => {
    // The real manifest of genara/postgresql: its option groups decides the folders.
    const double = (id: string) => {
      const parsed = parseManifestV2(id === 'genara/postgresql' ? postgresqlManifestJson : { ...nestManifest.manifest, id, target: 'project', appliesTo: ['database'], contributes: { databaseLayout: { kinds: ['collection'] } } });
      if (!parsed.ok) throw new Error('test double invalid');
      return { manifest: parsed.manifest, module: { apply: async () => {} } };
    };
    const databases = { d1: { name: 'billingdb' }, d2: { name: 'userdb' }, d3: { name: 'feeds', kind: 'collection' } };
    const group = { id: 'genara/postgresql', version: '2.17.0', configuration: { options: { groups: [{ name: 'main', databaseIds: ['d1', 'd2'] }] }, rules: {} } };
    const withTables = { ...specData, connections: {}, endpoints: {}, functions: {}, databases, plugins: [group] } as never;
    const store = new MemoryStore();
    const result = await runStack(store, { ...stack(true), plugins: [...stack(true).plugins, double('genara/postgresql'), double('genara/mongodb')], specData: withTables });
    expect(result.errors).toEqual([]);
    const root = store.read('.gitlab-ci.yml')!;
    expect(root).toContain('main-database:trigger:');
    expect(root).toContain('feeds-database:trigger:');
    expect(root).not.toContain('billingdb-database:trigger:');
  });

  it('triggers a group of genara/mongodb once, each database of alembic or goose, and only where the file exists', async () => {
    const double = (id: string) => {
      const parsed = parseManifestV2({ ...nestManifest.manifest, id, target: 'project', appliesTo: ['database'], contributes: id === 'genara/mongodb' ? { databaseLayout: { kinds: ['collection'] }, options: [{ key: 'groups', label: 'Groups', kind: 'groups', of: 'databases', default: [], maxGroups: 5 }] } : { databaseLayout: { kinds: ['relational'] } } });
      if (!parsed.ok) throw new Error('test double invalid');
      return { manifest: parsed.manifest, module: { apply: async () => {} } };
    };
    const databases = { d1: { name: 'billingdb' }, d2: { name: 'feeds', kind: 'collection' }, d3: { name: 'audit', kind: 'collection' } };
    const group = { id: 'genara/mongodb', version: '2.17.0', configuration: { options: { groups: [{ name: 'docs', databaseIds: ['d2', 'd3'] }] }, rules: {} } };
    const withTables = { ...specData, connections: {}, endpoints: {}, functions: {}, databases, plugins: [group] } as never;
    const store = new MemoryStore();
    const result = await runStack(store, { ...stack(true), plugins: [...stack(true).plugins, double('genara/mongodb'), double('genara/alembic')], specData: withTables });
    expect(result.errors).toEqual([]);
    const root = store.read('.gitlab-ci.yml')!;
    expect(root).toContain('docs-database:trigger:');
    expect(root).not.toContain('feeds-database:trigger:');
    expect(root).toContain('billingdb-database:trigger:');
    expect(root).toContain('      exists:\n        - databases/billingdb/.gitlab-ci.yml\n');
    expect(root).toContain('      exists:\n        - services/worker/.gitlab-ci.yml\n');
  });
});
