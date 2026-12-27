import { describe, expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { actor, assertDeterministic, connect, connectionsOf, cron, ep, fn, runStack, type StackInput, stubSpec, withDatabase, workloadsOf } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { CHART_ROOT } from '../src/apply';
import { readPostgresVersion } from '../src/capabilities';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import prismaManifestJson from '@genara/prisma/plugin.json';
import prismaModule from '@genara/prisma/src/apply';
import ciManifestJson from '@genara/gitlab-ci-yml/plugin.json';
import ciModule from '@genara/gitlab-ci-yml/src/apply';
import postgresqlManifestJson from '@genara/postgresql/plugin.json';
import postgresqlModule from '@genara/postgresql/src/apply';
import mongodbManifestJson from '@genara/mongodb/plugin.json';
import mongodbModule from '@genara/mongodb/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);
const now = '2026-01-01T00:00:00.000Z';

/**
 * Two services, one edge between them, one secret — enough for every derivation to show.
 *
 * `description` is set on the service AND on the variable although the spec schema marks both
 * optional: genara/nestjs-service crashes without them ("undefined is not an object (evaluating
 * 'value.toString')" for a service, "'input.replace'" for a variable). Measured, not assumed — the
 * template dereferences both unconditionally. That is a defect in the template, not in this
 * plugin, so the fixture works around it instead of hiding it.
 */
function twoServiceSpec(): ProjectSpecification {
  const specData = structuredClone(MINI_SPEC) as ProjectSpecification;

  specData.services['svc-web'] = {
    createdAt: now,
    updatedAt: now,
    id: 'svc-web',
    name: 'web-frontend',
    description: 'The browser-facing entry point.',
  } as unknown as ProjectSpecification['services'][string];

  // web-frontend may call billing-api's POST /invoices. billing-api is therefore NOT a graph
  // root; web-frontend is (nothing may call it).
  specData.connections = connectionsOf([ep('e-web'), ep('e-2')]);

  specData.endpoints['e-web'] = {
    createdAt: now,
    updatedAt: now,
    id: 'e-web',
    name: 'index',
    method: 'GET',
    path: '/',
    serviceId: 'svc-web',
  } as unknown as ProjectSpecification['endpoints'][string];

  specData.variables = {
    'var-1': {
      createdAt: now,
      updatedAt: now,
      id: 'var-1',
      name: 'apiToken',
      description: 'Token the API accepts.',
      kind: 'secret',
      value: '',
    },
    'var-2': {
      createdAt: now,
      updatedAt: now,
      id: 'var-2',
      name: 'logLevel',
      description: 'How chatty the service is.',
      kind: 'plaintext',
      value: 'info',
    },
  } as unknown as ProjectSpecification['variables'];
  specData.variableServiceAssociations = {
    'vsa-1': { createdAt: now, updatedAt: now, serviceId: 'svc-api', variableId: 'var-1' },
    'vsa-2': { createdAt: now, updatedAt: now, serviceId: 'svc-api', variableId: 'var-2' },
    'vsa-3': { createdAt: now, updatedAt: now, serviceId: 'svc-web', variableId: 'var-2', overrideValue: 'warn' },
  } as unknown as ProjectSpecification['variableServiceAssociations'];

  return specData;
}

const stack = (
  options: { prisma?: boolean; databases?: boolean; mongodb?: boolean; ci?: boolean; migrations?: boolean; goose?: boolean; alembic?: boolean; specData?: ProjectSpecification; chartOptions?: Record<string, unknown> } = {},
): StackInput => {
  const plugins: StackInput['plugins'] = [
    { manifest: load(nestManifestJson), module: nestModule },
  ];
  if (options.prisma || options.databases) plugins.push({ manifest: load(postgresqlManifestJson), module: postgresqlModule });
  if (options.mongodb) plugins.push({ manifest: load(mongodbManifestJson), module: mongodbModule });
  if (options.prisma) plugins.push({ manifest: load(prismaManifestJson), module: prismaModule, config: { options: { migrations: options.migrations === true } as never } });
  if (options.ci) plugins.push({ manifest: load(ciManifestJson), module: ciModule });
  if (options.goose) {
    // A double for genara/goose: the chart only reads which units got a goose Dockerfile.migrate.
    plugins.push({
      manifest: load({ manifestVersion: 2, id: 'genara/goose', version: '0.2.0', displayName: 'goose', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project', ownedPaths: ['databases/*/Dockerfile.migrate'] }),
      module: { apply: async (ctx) => ctx.workspace.write('databases/billing-api/Dockerfile.migrate', 'FROM scratch\n') },
    });
  }
  if (options.alembic) {
    // A double for genara/alembic: the chart only reads which units got an Alembic Dockerfile.migrate.
    plugins.push({
      manifest: load({ manifestVersion: 2, id: 'genara/alembic', version: '0.6.0', displayName: 'alembic', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project', ownedPaths: ['databases/*/Dockerfile.migrate'] }),
      module: { apply: async (ctx) => ctx.workspace.write('databases/billing-api/Dockerfile.migrate', 'FROM scratch\n') },
    });
  }
  plugins.push({ manifest, module, config: options.chartOptions ? { options: options.chartOptions as never } : undefined });

  return {
    plugins,
    services: [{ id: 'svc-api' }, { id: 'svc-web' }],
    spec: stubSpec(),
    specData: withPrismaRef(options.specData ?? (options.prisma ? withTable(twoServiceSpec()) : twoServiceSpec()), options),
  };
};

// genara/postgresql reads the option migrations of genara/prisma from the specification, as the kernel would.
const withPrismaRef = (specData: ProjectSpecification, options: { prisma?: boolean; migrations?: boolean }): ProjectSpecification =>
  options.prisma ? ({ ...specData, plugins: [...((specData as { plugins?: unknown[] }).plugins ?? []), { id: 'genara/prisma', version: '4.18.0', enabled: true, configuration: { options: { migrations: options.migrations === true }, rules: {} }, serviceIds: [] }] } as ProjectSpecification) : specData;

/** A database comes from a workflow arrow: billing-api reaches one, web-frontend none. */
const withTable = (specData: ProjectSpecification): ProjectSpecification => withDatabase(specData, 'svc-api', 'billing-api');

const helmAvailable = (): boolean =>
  Bun.spawnSync(['helm', 'version', '--short'], { stderr: 'pipe', stdout: 'pipe' }).exitCode === 0;

/** Writes the generated chart to disk and runs the real helm binary over it. */
function helm(store: MemoryStore, args: string[]): { code: number; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'helm-chart-plugin-'));
  try {
    for (const path of store.list()) {
      if (!path.startsWith(`${CHART_ROOT}/`)) continue;
      const target = join(root, path.slice(CHART_ROOT.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    const result = Bun.spawnSync(['helm', ...args, root], { stderr: 'pipe', stdout: 'pipe' });
    return {
      code: result.exitCode,
      out: `${result.stdout.toString()}\n${result.stderr.toString()}`,
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// The warnings of this plugin without the level in front.
const readWarnings = (result: Awaited<ReturnType<typeof runStack>>): string[] =>
  result.reports[manifest.id]!.log.filter((line) => line.startsWith('warn: ')).map((line) => line.slice('warn: '.length));

type Container = { name: string; securityContext: { readOnlyRootFilesystem: boolean }; volumeMounts: { name: string; mountPath: string }[] };
type Deployment = { metadata: { name: string }; spec: { template: { spec: { containers: Container[]; volumes: { name: string; emptyDir?: object }[] } } } };

describe('genara/helm', () => {
  it('derives one workload per service, with a port and a namespace from the slug', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('namespace: billing');
    expect(values).toContain('- name: billing-api');
    expect(values).toContain('port: 3000');
    expect(values).toContain('- name: web-frontend');
    expect(values).toContain('port: 3001');
  });

  it('renders both halves of an edge from the single allowlist entry', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;

    // Ingress half, at the callee.
    expect(values).toContain('- { app: web-frontend, path: "/invoices" }');
    // Egress half, at the caller — derived from the same entry, never declared twice.
    expect(values).toContain('calls: [billing-api]');
  });

  it('renders only identity for a service whose functions only a cron job starts', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const base = twoServiceSpec();
    const specData = {
      ...base,
      services: { ...base.services, 'svc-job': { id: 'svc-job', name: 'purger', createdAt: now, updatedAt: now } },
      functions: { ...base.functions, 'p-purge': { id: 'p-purge', name: 'Purge', description: '', serviceId: 'svc-job', createdAt: now, updatedAt: now } },
      cronJobs: { 'c-1': { id: 'c-1', name: 'nightly', schedule: '0 3 * * *', timezone: 'UTC', createdAt: now, updatedAt: now } },
      connections: { ...base.connections, ...connectionsOf([cron('c-1'), fn('p-purge')]) },
    } as unknown as ProjectSpecification;
    const input = stack({ specData });
    input.services = [{ id: 'svc-api' }, { id: 'svc-web' }, { id: 'svc-job' }];
    const store = new MemoryStore();
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);

    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values.slice(values.indexOf('- name: purger'))).toContain('cronOnly: true');
    expect(values.slice(values.indexOf('- name: billing-api'), values.indexOf('- name: purger'))).not.toContain('cronOnly: true');

    const rendered = render(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('kind: ServiceAccount\nmetadata:\n  name: purger');
    expect(rendered.out).not.toContain('kind: Deployment\nmetadata:\n  name: purger');
    expect(rendered.out).not.toContain('kind: Service\nmetadata:\n  name: purger');
    expect(rendered.out).toContain('kind: Deployment\nmetadata:\n  name: billing-api');
  }, 30_000);

  it('marks the graph root exposed and the called service not', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;

    const web = values.slice(values.indexOf('- name: web-frontend'));
    expect(web).toContain('exposed: true');
    const api = values.slice(values.indexOf('- name: billing-api'), values.indexOf('- name: web-frontend'));
    expect(api).not.toContain('exposed: true');
  });

  /** capability:database follows the workflow arrows, not a flag: a service without an arrow gets none. */
  it('adds database objects only for a service a workflow connects to a database', async () => {
    const without = new MemoryStore();
    await runStack(without, stack());
    expect(without.read(`${CHART_ROOT}/values.yaml`)).toContain('databases: []');

    const withPrisma = new MemoryStore();
    const result = await runStack(withPrisma, stack({ prisma: true }));
    expect(result.errors).toEqual([]);
    const values = withPrisma.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('    databases: [billing-api]');
    expect(values).toContain('  - name: billing-api\n    migrate: true\n    runner: psql\n    services:\n      - { name: billing-api, access: readwrite }');
  });

  it('refuses a MongoDB database instead of rendering services without it', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ prisma: true, mongodb: true, specData: withDatabase(withTable(twoServiceSpec()), 'svc-api', 'feeds', 'readwrite', 'mongodb') }));
    expect(result.errors.join(' ')).toContain('the helm chart cannot deploy MongoDB databases yet (feeds)');
  });

  it('grants each service of a shared database what its arrow allows, migrated by the database migrator', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const specData = withDatabase(withDatabase(twoServiceSpec(), 'svc-api', 'shop'), 'svc-web', 'shop', 'read');
    const store = new MemoryStore();
    const result = await runStack(store, stack({ prisma: true, migrations: true, specData }));
    expect(result.errors).toEqual([]);
    const rendered = render(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('  name: shop\n  owner: shop-migrator');
    expect(rendered.out).toContain('      - name: shop-migrator\n        ensure: present');
    expect(rendered.out).toContain('serviceAccountName: shop-migrator');
    expect(rendered.out).toContain('    - "shop-migrator"');
    expect(rendered.out).toContain('postgresql://shop-migrator@billing-postgres-rw.billing.svc.cluster.local:5432/shop?');
    expect(rendered.out).toContain("grantee NOT IN ('PUBLIC', 'shop-migrator', 'billing-api', 'web-frontend')");
    expect(rendered.out).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "billing-api";');
    expect(rendered.out).toContain('GRANT SELECT ON ALL TABLES IN SCHEMA public TO "web-frontend";');
    expect(rendered.out).toContain('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO "web-frontend";');
    expect(rendered.out).toContain('postgresql://web-frontend@billing-postgres-rw.billing.svc.cluster.local:5432/shop?');
  }, 30_000);

  it('deploys a group of genara/postgresql as one database with one migrator and one URL per workload', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const base = withDatabase(withDatabase(withDatabase(twoServiceSpec(), 'svc-api', 'orders'), 'svc-api', 'users', 'read'), 'svc-web', 'users', 'read');
    const group = { id: 'genara/postgresql', version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name: 'shop', databaseIds: ['db-orders', 'db-users'] }] }, rules: {} }, serviceIds: [] };
    const specData = { ...base, plugins: [...(base.plugins ?? []), group] } as ProjectSpecification;
    const store = new MemoryStore();
    const result = await runStack(store, stack({ databases: true, specData }));
    expect(result.errors).toEqual([]);
    expect(result.reports['genara/helm']!.log).toContain('warn: billing-api: database users is readwrite through the group shop, read alone');
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('databases:\n  - name: shop\n    migrate: true\n    runner: psql\n    services:\n      - { name: billing-api, access: readwrite }\n      - { name: web-frontend, access: read }\n');
    expect(values).toContain('    databases: [shop]');
    expect(values).not.toContain('name: orders');
    const rendered = render(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('  name: shop\n  owner: shop-migrator');
    expect(rendered.out).toContain('- name: SHOP_DATABASE_URL');
    expect(rendered.out).toContain('              sh migrate.sh\n');
    expect(rendered.out).toContain('- name: DATABASE_URL\n              value: "postgresql://billing-api@billing-postgres-rw.billing.svc.cluster.local:5432/shop?');
  }, 30_000);

  it('keeps a database genara/alembic migrates out of its group, as genara/postgresql does', async () => {
    const base = withDatabase(withDatabase(twoServiceSpec(), 'svc-api', 'orders'), 'svc-api', 'billing-api');
    const group = { id: 'genara/postgresql', version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name: 'shop', databaseIds: ['db-orders', 'db-billing-api'] }] }, rules: {} }, serviceIds: [] };
    const alembicDouble = {
      manifest: load({ manifestVersion: 2, id: 'genara/alembic', version: '0.6.0', displayName: 'alembic', description: 'test double', vendor: 'Genara', engines: { genara: '^2.1.0' }, main: 'src/apply.ts', target: 'project', ownedPaths: ['databases/*/alembic.ini'] }),
      module: { apply: async (ctx: { workspace: { write: (path: string, content: string) => Promise<void> } }) => ctx.workspace.write('databases/billing-api/alembic.ini', '[alembic]\n') },
    };
    const scope = { id: 'genara/alembic', version: '0.6.0', enabled: true, configuration: {}, databaseIds: ['db-billing-api'] };
    const input = stack({ databases: true, specData: { ...base, plugins: [...(base.plugins ?? []), group, scope] } as ProjectSpecification });
    input.plugins.splice(input.plugins.length - 1, 0, alembicDouble as never);
    const store = new MemoryStore();
    expect((await runStack(store, input)).errors).toEqual([]);
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('    databases: [billing-api, shop]');
    expect(values).toContain('  - name: billing-api\n    migrate: false\n');
    expect(values).toContain('  - name: shop\n    migrate: true\n    runner: psql\n');
  });

  it('lets the managed default-deny reach the database: ingress from its callers and migrate job, egress to the API server', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const specData = withDatabase(withDatabase(twoServiceSpec(), 'svc-api', 'shop'), 'svc-web', 'shop', 'read');
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true, migrations: true, specData }));
    const rendered = render(store);
    expect(rendered.code).toBe(0);
    const policy = rendered.out.slice(rendered.out.indexOf('kind: CiliumNetworkPolicy\nmetadata:\n  name: billing-postgres'));
    const body = policy.slice(0, policy.indexOf('\n---'));
    expect(body).toContain('app: billing-postgres');
    expect(body).toContain('            app: billing-api\n');
    expect(body).toContain('            app: web-frontend\n');
    expect(body).toContain('            app: shop-migrate\n');
    expect(body).toContain('k8s:io.kubernetes.pod.namespace: cnpg-system');
    expect(body).toContain('        - kube-apiserver');
    expect(body).not.toContain('rook-ceph-rgw');
    expect(rendered.out).toContain('kind: CiliumNetworkPolicy\nmetadata:\n  name: shop-migrate');
  }, 30_000);

  it('adds the object store to the database egress only when backups are on', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true, chartOptions: { postgresBackup: true } }));
    const rendered = renderWith(store, POSTGRES_SET);
    expect(rendered.code).toBe(0);
    const policy = rendered.out.slice(rendered.out.indexOf('kind: CiliumNetworkPolicy\nmetadata:\n  name: billing-postgres'));
    expect(policy.slice(0, policy.indexOf('\n---'))).toContain('app: rook-ceph-rgw');
  }, 30_000);

  it('gives a service with several databases one URL per database', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const specData = withDatabase(withDatabase(twoServiceSpec(), 'svc-web', 'shop'), 'svc-web', 'archive');
    const store = new MemoryStore();
    await runStack(store, stack({ databases: true, specData }));
    const rendered = render(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('- name: SHOP_DATABASE_URL');
    expect(rendered.out).toContain('- name: ARCHIVE_DATABASE_URL');
  }, 30_000);

  it('names the secret keys and leaves their delivery to the delivery plugin, warning when it is absent', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('secrets: [API_TOKEN]');
    expect(values).toContain('secretDelivery: {}');
    expect(store.read(`${CHART_ROOT}/templates/secrets.yaml`)).toBeNull();
    expect(result.reports[manifest.id]?.log).toContain(
      'warn: billing-api: declares API_TOKEN but no delivery plugin is in the stack — the container starts without them',
    );
  });

  it('writes the plaintext variables as workloadEnv by workload name, never as secrets', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('workloadEnv:\n  billing-api:\n    LOG_LEVEL: "info"\n  web-frontend:\n    LOG_LEVEL: "warn"');
    expect(values).toContain('secrets: [API_TOKEN]');
    expect(values).not.toContain('secrets: [API_TOKEN, LOG_LEVEL]');
  });

  it('renders the plaintext env into the container, the own value of a service winning over the default', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());
    const base = ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway'];

    const rendered = helm(store, base);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('- name: LOG_LEVEL\n              value: "info"');
    expect(rendered.out).toContain('- name: LOG_LEVEL\n              value: "warn"');

    const overridden = helm(store, [...base, '--set', 'workloadEnv.billing-api.LOG_LEVEL=debug']);
    expect(overridden.code).toBe(0);
    expect(overridden.out).toContain('- name: LOG_LEVEL\n              value: "debug"');
    expect(overridden.out).toContain('- name: LOG_LEVEL\n              value: "warn"');
  }, 30_000);

  it('wires secrets as env or as files under /run/secrets exactly as secretDelivery says, and not at all without it', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());
    const base = ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway'];

    const none = helm(store, base);
    expect(none.code).toBe(0);
    expect(none.out).not.toContain('billing-api-secrets');
    expect(none.out).not.toContain('SECRETS_DIR');

    const env = helm(store, [...base, '--set', 'secretDelivery.billing-api.mode=env']);
    expect(env.code).toBe(0);
    expect(env.out).toContain('name: billing-api-secrets');
    expect(env.out).toContain('secretRef:');
    expect(env.out).not.toContain('mountPath: /run/secrets');

    const file = helm(store, [...base, '--set', 'secretDelivery.billing-api.mode=file']);
    expect(file.code).toBe(0);
    expect(file.out).toContain('secretName: billing-api-secrets');
    expect(file.out).toContain('mountPath: /run/secrets');
    expect(file.out).toContain('name: SECRETS_DIR');
    expect(file.out).not.toContain('secretRef:');
  }, 30_000);

  it('writes the guarantee table and the stateful decision document', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true }));

    expect(store.read(`${CHART_ROOT}/GUARANTEES.md`)).toContain('Default deny');
    const stateful = store.read(`${CHART_ROOT}/STATEFUL.md`)!;
    expect(stateful).toContain('helm.sh/resource-policy: keep');
    expect(stateful).toContain('orphaned');
  });

  it('appends a deploy job that commits the digest into image-digests.yaml', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ ci: true }));
    const pipeline = store.read('services/billing-api/.gitlab-ci.yml')!;
    expect(pipeline).toContain('"$[[ inputs.unit ]]:deploy:digest":');
    expect(pipeline).toContain('needs: ["$[[ inputs.unit ]]:manifest", "$[[ inputs.unit ]]:scan"]');
    expect(pipeline).toContain('DIGEST_PUSH_TOKEN');
    await runStack(store, stack({ ci: true }));
    expect(store.read('services/billing-api/.gitlab-ci.yml')!.split(':deploy:digest":').length - 1).toBe(1);
    expect(pipeline).toContain('sed -i "s|^  billing-api:.*|  billing-api: \\"$IMAGE_DIGEST\\"|" image-digests.yaml');
    expect(pipeline).toContain('git commit -m "deploy(billing-api): $IMAGE_DIGEST"');
    // The generator never ships the digest file: CI is its only owner.
    expect(store.read(`${CHART_ROOT}/image-digests.yaml`)).toBeNull();
  });

  it('pins the image by digest once image-digests.yaml carries one, and falls back to the tag before', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());
    const byTag = render(store);
    expect(byTag.code).toBe(0);
    expect(byTag.out).toContain('image: "billing-api:latest"');

    const pinned = helm(store, [
      'template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal',
      '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway', '--set', 'image.registry=registry.example.test/acme',
      '--set', 'digests.billing-api=sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    ]);
    expect(pinned.code).toBe(0);
    expect(pinned.out).toContain('image: "registry.example.test/acme/billing-api@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"');
    expect(pinned.out).toContain('image: "registry.example.test/acme/web-frontend:latest"');
  }, 30_000);

  it('refuses an edge whose target is not a service', async () => {
    const specData = twoServiceSpec();
    specData.endpoints['e-orphan'] = { ...specData.endpoints['e-2']!, id: 'e-orphan', serviceId: 'svc-missing' };
    specData.connections = connectionsOf([ep('e-web'), ep('e-orphan')]);

    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData }));
    expect(result.errors.some((error) => error.includes('ERR_EDGE_TARGET_UNKNOWN'))).toBe(true);
  });

  /**
   * World is not a workload and never will be. Before, such a caller produced an edge with an
   * unresolved `from`, which validate() flagged as ERR_EDGE_ACTOR_UNKNOWN, fatal in this plugin:
   * a project with a public endpoint could not export at all.
   */
  it('accepts World as a caller without raising ERR_EDGE_ACTOR_UNKNOWN', async () => {
    const specData = connect(twoServiceSpec(), [actor('world'), ep('e-2')]);

    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData }));
    expect(result.errors.some((error) => error.includes('ERR_EDGE_ACTOR_UNKNOWN'))).toBe(false);
    expect(store.read(`${CHART_ROOT}/GUARANTEES.md`)).toContain('Default deny');
  });

  it('turns a role caller into no caller and no network edge', async () => {
    const specData = connect(twoServiceSpec(), [actor('admin'), ep('e-2')]);

    const store = new MemoryStore();
    const result = await runStack(store, stack({ specData }));
    expect(result.errors).toEqual([]);
    expect(store.read(`${CHART_ROOT}/values.yaml`)).not.toContain('app: admin');
    expect(store.read(`${CHART_ROOT}/GUARANTEES.md`)).toContain('| Caller role |');
  });

  /**
   * The real binary, not a shape assertion. A chart that renders in a test but not in helm is the
   * failure mode this catches; there is no silent skip, because a skipped verification reads as a
   * passed one.
   */
  it('helm lint and helm template both succeed on the rendered chart', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');

    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true }));

    const lint = helm(store, ['lint', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal']);
    expect(lint.out).not.toContain('[ERROR]');
    expect(lint.code).toBe(0);

    const rendered = helm(store, [
      'template',
      'billing',
      '--set',
      'domain=example.test',
      '--set',
      'trustDomain=example.internal',
      '--set',
      'gateway.name=platform',
      '--set',
      'gateway.namespace=gateway',
    ]);
    expect(rendered.code).toBe(0);

    // The derivations that must survive rendering, not just appear in values.
    expect(rendered.out).toContain('kind: ClusterSPIFFEID');
    expect(rendered.out).toContain('spiffe://example.internal/ns/{{ .PodMeta.Namespace }}');
    expect(rendered.out).toContain('BILLING_API_URL');
    const deployments = rendered.out.split('\n---\n').filter((part) => part.includes('\nkind: Deployment\n')).map((part) => Bun.YAML.parse(part) as Deployment);
    expect(deployments.length).toBeGreaterThan(1);
    for (const { metadata, spec } of deployments) {
      const app = spec.template.spec.containers.find(({ name }) => name === metadata.name)!;
      expect(app.securityContext.readOnlyRootFilesystem).toBe(true);
      expect(app.volumeMounts).toContainEqual({ name: 'tmp', mountPath: '/tmp' });
      expect(spec.template.spec.volumes).toContainEqual({ name: 'tmp', emptyDir: {} });
    }
    expect(rendered.out).toContain('https://billing-api.billing.svc.cluster.local:3000');
    expect(rendered.out).toContain('hostnames:');
    expect(rendered.out).toContain('web-frontend.example.test');
    expect(rendered.out).toContain('helm.sh/resource-policy: keep');
    expect(rendered.out).toContain('clientcert=verify-full');
    // Renders the whole stack and then shells out to the real helm TWICE (lint + template).
    // It hit bun's 5s default on the CI runner at 5.001s and failed the pipeline while passing
    // in 2.1s locally (measured 2026-09-08); the sibling test below was 1.1s from the same edge.
  }, 30_000);

  /** An empty domain must stop the render, not produce a route to nowhere. */
  it('fails the render when the platform injected no domain', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());

    const rendered = helm(store, ['template', 'billing', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform']);
    expect(rendered.code).not.toBe(0);
    expect(rendered.out).toContain('domain is empty');
    // 3.9s on the CI runner, see the timeout above.
  }, 30_000);

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack({ prisma: true, ci: true }));
  });

  const render = (store: MemoryStore) =>
    helm(store, ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway']);

  const POSTGRES_SET = ['--set', 'objectStore.name=store', '--set', 'objectStore.namespace=rook-ceph', '--set', 'objectStore.storageClass=rook-ceph-bucket'];
  const renderWith = (store: MemoryStore, extra: string[] = []) =>
    helm(store, ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway', ...extra]);

  it('renders no backup and no certificates by default, as before', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true }));

    const rendered = renderWith(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).not.toContain('kind: ScheduledBackup');
    expect(rendered.out).not.toContain('kind: ObjectStore');
    expect(rendered.out).not.toContain('kind: Certificate');
    expect(rendered.out).not.toContain('barman-cloud');
    expect(store.read(`${CHART_ROOT}/values.yaml`)).toContain('enabled: false');
    expect(rendered.out).toContain('kind: Cluster\n');
    expect(rendered.out).toContain('  imageName: ghcr.io/cloudnative-pg/postgresql:17.12-standard-trixie\n');
  }, 30_000);

  it('grants a database to the app of a genara/nestjs group, the role its certificate logs in as', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const base = withDatabase(withTable(twoServiceSpec()), 'svc-web', 'billing-api', 'read');
    // An app has one environment: web-frontend's own LOG_LEVEL would stop the group.
    delete (base.variableServiceAssociations as Record<string, unknown>)['vsa-3'];
    const nest = { id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] };
    const workloads = workloadsOf([{ name: 'core', serviceIds: ['svc-api', 'svc-web'] }]);
    const specData = { ...base, workloads, plugins: [...(base.plugins ?? []), nest] } as ProjectSpecification;
    const store = new MemoryStore();
    expect((await runStack(store, stack({ databases: true, specData }))).errors).toEqual([]);
    expect(store.read(`${CHART_ROOT}/values.yaml`)).toContain('  - name: billing-api\n    migrate: true\n    runner: psql\n    services:\n      - { name: core, access: readwrite }\n');
    const rendered = renderWith(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "core";');
    expect(rendered.out).not.toContain('TO "billing-api";');
    expect(rendered.out).not.toContain('TO "web-frontend";');

    const goose = new MemoryStore();
    expect((await runStack(goose, stack({ databases: true, goose: true, specData }))).errors).toEqual([]);
    expect(renderWith(goose).out).toContain('{\\"owner\\":\\"billing-api-migrator\\",\\"services\\":[{\\"access\\":\\"readwrite\\",\\"name\\":\\"core\\"}]}');
  }, 30_000);

  it('runs the PostgreSQL version genara/postgresql is set to', async () => {
    const base = withTable(twoServiceSpec());
    const reference = (version: string) => ({ id: 'genara/postgresql', version: '2.17.0', enabled: true, configuration: { options: { version }, rules: {} }, serviceIds: [] });
    const store = new MemoryStore();
    expect((await runStack(store, stack({ databases: true, specData: { ...base, plugins: [...(base.plugins ?? []), reference('19.0')] } as ProjectSpecification }))).errors).toEqual([]);
    expect(store.read(`${CHART_ROOT}/values.yaml`)).toContain('  imageName: ghcr.io/cloudnative-pg/postgresql:19.0-standard-trixie\n');
  });

  it('falls back to 17.12 without genara/postgresql or with a version it does not offer', () => {
    const info = { manifest: load(postgresqlManifestJson) };
    const plugins = (present: boolean) => ({ has: () => present, get: () => (present ? info : undefined), all: () => [] }) as never;
    const specData = (version: string) => ({ plugins: [{ id: 'genara/postgresql', configuration: { options: { version } } }] }) as never;
    expect(readPostgresVersion({ plugins: plugins(false), specData: specData('18.7') })).toBe('17.12');
    expect(readPostgresVersion({ plugins: plugins(true), specData: specData('18.7') })).toBe('18.7');
    expect(readPostgresVersion({ plugins: plugins(true), specData: specData('14.1') })).toBe('17.12');
  });

  it('gives a group of genara/nestjs the named URL even for one database, as genara/prisma reads it', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const base = withTable(twoServiceSpec());
    const nest = { id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] };
    const workloads = workloadsOf([{ name: 'core', serviceIds: ['svc-api'] }]);
    const store = new MemoryStore();
    expect((await runStack(store, stack({ databases: true, specData: { ...base, workloads, plugins: [...(base.plugins ?? []), nest] } as ProjectSpecification }))).errors).toEqual([]);
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('  - name: core\n');
    expect(values).toContain('    databases: [billing-api]\n    # A workload of several services: it reads HOST, and <DATABASE>_DATABASE_URL even for one database.\n    grouped: true\n');
    const rendered = renderWith(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('- name: BILLING_API_DATABASE_URL\n              value: "postgresql://core@billing-postgres-rw.billing.svc.cluster.local:5432/billing-api?');
    expect(rendered.out).not.toContain('- name: DATABASE_URL\n              value: "postgresql://core@');
  }, 30_000);

  it('renders the backup chain from the options: claim, daily backup at the hour, retention, WAL archiver', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true, chartOptions: { postgresBackup: true, postgresBackupHour: 5, postgresBackupRetentionDays: 14 } }));

    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('schedule: "0 0 5 * * *"');
    expect(values).toContain('retention: 14d');

    const rendered = renderWith(store, POSTGRES_SET);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('kind: ObjectBucketClaim');
    expect(rendered.out).toContain('bucketName: billing-postgres-backup');
    expect(rendered.out).toContain('kind: ScheduledBackup');
    expect(rendered.out).toContain('schedule: "0 0 5 * * *"');
    expect(rendered.out).toContain('immediate: false');
    expect(rendered.out).toContain('retentionPolicy: "14d"');
    expect(rendered.out).toContain('destinationPath: s3://billing-postgres-backup/billing-postgres');
    expect(rendered.out).toContain('endpointURL: http://rook-ceph-rgw-store.rook-ceph.svc:8080');
    expect(rendered.out).toContain('isWALArchiver: true');
    expect(rendered.out).toContain('barmanObjectName: billing-postgres');
  }, 30_000);

  it('refuses a backup without the platform object store, naming what is missing', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true, chartOptions: { postgresBackup: true } }));

    const rendered = renderWith(store);
    expect(rendered.code).not.toBe(0);
    expect(rendered.out).toContain("needs the platform's objectStore values");
  }, 30_000);

  it('issues server and replication certificates from the OpenBao issuer and points the cluster at them', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true, chartOptions: { postgresCertificates: 'openbao' } }));

    const rendered = renderWith(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('name: billing-postgres-server');
    expect(rendered.out).toContain('commonName: streaming_replica');
    expect(rendered.out).toContain('name: openbao-cnpg');
    expect(rendered.out).toContain('algorithm: ECDSA');
    expect(rendered.out).toContain('serverTLSSecret: billing-postgres-server-tls');
    expect(rendered.out).toContain('clientCASecret: pki-root-trust');
    expect(rendered.out).toContain('replicationTLSSecret: billing-postgres-replication-tls');
    expect(rendered.out).toContain('cnpg.io/reload');
  }, 30_000);

  it('falls back to the defaults for an out-of-range hour, and stays deterministic with every option on', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true, chartOptions: { postgresBackup: true, postgresBackupHour: 99, postgresBackupRetentionDays: 0 } }));
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('schedule: "0 0 3 * * *"');
    expect(values).toContain('retention: 30d');
    await assertDeterministic(stack({ prisma: true, chartOptions: { postgresBackup: true, postgresCertificates: 'openbao' } }));
  });

  it('labels the namespace as an OTLP client only when globalEnv names an OTLP endpoint', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    await runStack(store, stack());
    const base = ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=platform', '--set', 'gateway.namespace=gateway'];

    const plain = helm(store, base);
    expect(plain.code).toBe(0);
    expect(plain.out).toContain('genara.io/gateway-ingress: "true"');
    expect(plain.out).not.toContain('genara.io/otlp-client');

    const observed = helm(store, [...base, '--set', 'globalEnv.OTEL_EXPORTER_OTLP_ENDPOINT=http://otel.observability.svc.cluster.local:4318']);
    expect(observed.code).toBe(0);
    expect(observed.out).toContain('genara.io/gateway-ingress: "true"\n    # The collector');
    expect(observed.out).toContain('genara.io/otlp-client: "true"');
  }, 30_000);

  it('gives a database workload its certificate DATABASE_URL and migrates only from the database migrate image', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const appImage = new MemoryStore();
    await runStack(appImage, stack({ prisma: true }));
    expect(appImage.read(`${CHART_ROOT}/values.yaml`)).toContain('    migrate: true\n    runner: psql\n');
    const plain = render(appImage);
    expect(plain.code).toBe(0);
    expect(plain.out).toContain('postgresql://billing-api@billing-postgres-rw.billing.svc.cluster.local:5432/billing-api?sslmode=verify-full&sslcert=/certs/spiffe/fullchain.pem');
    expect(plain.out).not.toContain('prisma:migrate');
    // Without Prisma's deploy the psql image of genara/postgresql migrates, over <NAME>_DATABASE_URL with the PEM certificate.
    const start = plain.out.indexOf('kind: Job');
    const job = plain.out.slice(start, plain.out.indexOf('\n---', start));
    expect(job).toContain('image: "billing-api-database:migrate"');
    expect(job).toContain('sh migrate.sh\n              psql "$BILLING_API_DATABASE_URL" -qX -v ON_ERROR_STOP=1 --single-transaction -f - <<\'SQL\'\n              DO $grants$\n');
    expect(job).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "billing-api";');
    expect(job).toContain('- name: BILLING_API_DATABASE_URL\n              value: "postgresql://billing-api-migrator@billing-postgres-rw.billing.svc.cluster.local:5432/billing-api?sslmode=verify-full&sslcert=/certs/spiffe/fullchain.pem&sslkey=/certs/spiffe/privkey.pem&sslrootcert=/certs/spiffe/bundle.pem"');
    expect(job).not.toContain('prisma');
    expect(job).not.toContain('openssl');
    expect(helm(appImage, ['lint', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal']).code).toBe(0);

    const migrateImage = new MemoryStore();
    const result = await runStack(migrateImage, stack({ prisma: true, migrations: true }));
    expect(result.errors).toEqual([]);
    expect(migrateImage.read(`${CHART_ROOT}/values.yaml`)).toContain('migrate: true');
    const rendered = render(migrateImage);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('image: "billing-api-database:migrate"');
    expect(rendered.out).toContain('billing-api-migrator@billing-postgres-rw.billing.svc.cluster.local:5432/billing-api?sslmode=verify-full&sslidentity=');
    expect(rendered.out).toContain("node_modules/.bin/prisma db execute --stdin <<'SQL'\n              DO $grants$\n              DECLARE r record;\n");
    expect(rendered.out).toContain('ON SEQUENCES TO "billing-api";\n              SQL\n');
    expect(rendered.out).toContain('openssl pkcs12 -export');
    expect(rendered.out).toContain('sslidentity=/tmp/svid.p12');
    expect(rendered.out).toContain('node_modules/.bin/prisma migrate deploy');
    expect(rendered.out).not.toContain('"npm", "run", "prisma:migrate"');
  }, 30_000);

  it('runs goose\'s runner with deploy for a database genara/goose migrates: PEM certificate, grants as JSON', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack({ databases: true, goose: true, specData: withTable(twoServiceSpec()) }));
    expect(result.errors).toEqual([]);
    expect(store.read(`${CHART_ROOT}/values.yaml`)).toContain('  - name: billing-api\n    migrate: true\n    runner: goose\n');
    const rendered = render(store);
    expect(rendered.code).toBe(0);
    const start = rendered.out.indexOf('kind: Job');
    const job = rendered.out.slice(start, rendered.out.indexOf('\n---', start));
    expect(job).toContain('image: "billing-api-database:migrate"');
    expect(job).toContain('args: ["deploy"]');
    expect(job).toContain('billing-api-migrator@billing-postgres-rw.billing.svc.cluster.local:5432/billing-api?sslmode=verify-full&sslcert=/certs/spiffe/fullchain.pem&sslkey=/certs/spiffe/privkey.pem&sslrootcert=/certs/spiffe/bundle.pem');
    expect(job).toContain('value: "{\\"owner\\":\\"billing-api-migrator\\",\\"services\\":[{\\"access\\":\\"readwrite\\",\\"name\\":\\"billing-api\\"}]}"');
    expect(job).toContain('readOnlyRootFilesystem: true');
    expect(job).not.toContain('prisma');
    expect(job).not.toContain('openssl');
    const lint = helm(store, ['lint', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal']);
    expect(lint.code).toBe(0);
  }, 30_000);

  it('runs alembic upgrade head and grants.py for a database genara/alembic migrates, with the PEM certificate', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack({ databases: true, alembic: true, specData: withTable(twoServiceSpec()) }));
    expect(result.errors).toEqual([]);
    expect(store.read(`${CHART_ROOT}/values.yaml`)).toContain('  - name: billing-api\n    migrate: true\n    runner: alembic\n');
    const rendered = render(store);
    expect(rendered.code).toBe(0);
    const start = rendered.out.indexOf('kind: Job');
    const job = rendered.out.slice(start, rendered.out.indexOf('\n---', start));
    expect(job).toContain('            - |\n              alembic upgrade head\n              python grants.py\n');
    expect(job).toContain('billing-api-migrator@billing-postgres-rw.billing.svc.cluster.local:5432/billing-api?sslmode=verify-full&sslcert=/certs/spiffe/fullchain.pem&sslkey=/certs/spiffe/privkey.pem&sslrootcert=/certs/spiffe/bundle.pem');
    expect(job).toContain('value: "{\\"owner\\":\\"billing-api-migrator\\",\\"services\\":[{\\"access\\":\\"readwrite\\",\\"name\\":\\"billing-api\\"}]}"');
    expect(job).toContain('readOnlyRootFilesystem: true');
    expect(job).not.toContain('prisma');
    const lint = helm(store, ['lint', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal']);
    expect(lint.code).toBe(0);
  }, 30_000);

  it('is deterministic with every measured capability (mandatory)', async () => {
    await assertDeterministic(stack({ prisma: true, ci: true, migrations: true }));
  });

  it('rewrites the static templates when a service is added', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    store.write(`${CHART_ROOT}/templates/_helpers.tpl`, '# hand-edited\n');

    const specData = twoServiceSpec();
    specData.services['svc-extra'] = {
      createdAt: now,
      updatedAt: now,
      id: 'svc-extra',
      name: 'reporting',
      description: 'Extra service.',
    } as unknown as ProjectSpecification['services'][string];

    await runStack(store, {
      ...stack({ specData }),
      services: [{ id: 'svc-api' }, { id: 'svc-web' }, { id: 'svc-extra' }],
    });

    expect(store.read(`${CHART_ROOT}/templates/_helpers.tpl`)).not.toBe('# hand-edited\n');
    expect(store.read(`${CHART_ROOT}/values.yaml`)).toContain('- name: reporting');
  });

  it('takes registry, pull secret, gateway and collector from its options', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const chartOptions = { imageRegistry: 'registry.example.test/acme', imagePullSecret: 'pull', gatewayName: 'platform', gatewayNamespace: 'gateway', otlpEndpoint: 'http://otel.observability.svc.cluster.local:4318' };
    const result = await runStack(store, stack({ chartOptions }));
    expect(result.errors).toEqual([]);
    expect(readWarnings(result).filter((line) => line.startsWith('option '))).toEqual([]);

    const rendered = helm(store, ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal']);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('image: "registry.example.test/acme/billing-api:latest"');
    expect(rendered.out).toContain('imagePullSecrets:\n        - name: pull');
    expect(rendered.out).toContain('- name: platform\n      namespace: gateway\n      sectionName: https');
    expect(rendered.out).toContain('- name: OTEL_EXPORTER_OTLP_ENDPOINT\n              value: "http://otel.observability.svc.cluster.local:4318"');
    expect(rendered.out).toContain('genara.io/otlp-client: "true"');
  }, 30_000);

  it('leaves out what an option gives no value for, and names the option', async () => {
    if (!helmAvailable()) throw new Error('helm is not on PATH');
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(readWarnings(result).filter((line) => line.startsWith('option ')).map((line) => line.split(' ')[1])).toEqual(['imageRegistry', 'gatewayName']);
    const values = store.read(`${CHART_ROOT}/values.yaml`)!;
    expect(values).toContain('\nimage:\n  tag: latest\n  pullPolicy: Always\n\n#');
    expect(values).toContain('\ngateway:\n  tls: true\n\n#');
    for (const key of ['registry:', 'imagePullSecret:', 'globalEnv:', 'extraPorts:']) expect(values).not.toContain(key);

    const rendered = helm(store, ['template', 'billing', '--set', 'trustDomain=example.internal']);
    expect(rendered.code).toBe(0);
    expect(rendered.out).not.toContain('kind: HTTPRoute');
    // A gateway in the namespace of the project needs no namespace on the reference.
    const local = helm(store, ['template', 'billing', '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--set', 'gateway.name=own']);
    expect(local.out).toContain('- name: own\n      sectionName: https');
  }, 30_000);

  it('does not ask for a gateway when no workload is exposed', async () => {
    const specData = twoServiceSpec();
    specData.endpoints = {};
    specData.connections = {};
    const result = await runStack(new MemoryStore(), stack({ specData }));
    expect(readWarnings(result).some((line) => line.includes('gatewayName'))).toBe(false);
  });

  it('always rewrites values.yaml, even when nothing spec-relevant changed', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    store.write(`${CHART_ROOT}/values.yaml`, '# hand-edited\n');

    const specData = twoServiceSpec();
    specData.description = 'Updated.';
    await runStack(store, stack({ specData }));

    expect(store.read(`${CHART_ROOT}/values.yaml`)).not.toBe('# hand-edited\n');
    expect(store.read(`${CHART_ROOT}/values.yaml`)).toContain('namespace: billing');
  });
});
