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
import ciManifestJson from '@genara/gitlab-ci-yml/plugin.json';
import ciModule from '@genara/gitlab-ci-yml/src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import fastapiManifestJson from '@genara/fastapi/plugin.json';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// The real framework manifests carry the runtime profiles; only their programs are stubbed.
const double = (raw: object, apply: LoadedPlugin['module']['apply'] = async () => {}): LoadedPlugin => ({
  manifest: load({ ...raw, dependencies: {}, extends: {}, ownedPaths: ['**'] }),
  module: { apply },
});

const nestDouble = double(nestManifestJson, async (ctx) => {
  const name = (ctx.specData.services ?? {})[ctx.serviceId!]?.name;
  await ctx.workspace.write(`services/${name}/package.json`, '{}\n');
});
const fastapiDouble = double(fastapiManifestJson);

// Like the real plugin it writes nothing for a service that reaches no database: here only billing-api has one.
const prismaDouble: LoadedPlugin = {
  manifest: load({
    manifestVersion: 2,
    id: 'genara/prisma',
    version: '1.5.0',
    displayName: 'Prisma',
    description: 'test double',
    vendor: 'Genara',
    engines: { genara: '^2.0.0' },
    main: 'src/apply.ts',
    // A double writes whatever its test needs; the kernel checks ownedPaths since plugin-sdk 0.2.1.
    ownedPaths: ['**'],
    target: 'service',
    appliesTo: ['service'],
  }),
  module: {
    apply: async (ctx) => {
      if (ctx.serviceId !== 's1') return;
      await ctx.workspace.write('services/billing-api/prisma/schema.prisma', '');
      await ctx.workspace.write('services/billing-api/prisma.config.ts', '');
    },
  },
};

const specData: Partial<ProjectSpecification> = {
  name: 'Billing',
  services: {
    s1: { name: 'billing-api' },
    s2: { name: 'worker' },
  } as ProjectSpecification['services'],
};

const stack = (options: { ci?: boolean; docker?: boolean; prisma?: boolean } = {}): StackInput => {
  const plugins: LoadedPlugin[] = [
    // The language plugins carry toolchain and images; the framework profiles only add their own part.
    nestDouble,
  ];
  if (options.prisma) plugins.push(prismaDouble);
  if (options.ci !== false) plugins.push({ manifest: load(ciManifestJson), module: ciModule });
  if (options.docker !== false) plugins.push({ manifest, module });
  return { plugins, services: [{ id: 's1' }, { id: 's2' }], spec: stubSpec(), specData };
};

describe('genara/dockerfile', () => {
  it('writes a digest-pinned COPY-only Dockerfile per service', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    for (const name of ['billing-api', 'worker']) {
      const dockerfile = store.read(`services/${name}/Dockerfile`)!;
      expect(dockerfile).toContain('gcr.io/distroless/nodejs24-debian13:nonroot@sha256:');
      expect(dockerfile).not.toContain('RUN ');
      expect(store.read(`services/${name}/.dockerignore`)).not.toBeNull();
    }
  });

  it('appends the shared CI templates exactly once despite two services', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const base = store.read('services/.gitlab-ci-service-base.yml')!;
    expect(base.split('.image:').length - 1).toBe(1);
    expect(base).toContain('.manifest:');
    expect(base).toContain('.scan:');
  });

  it('appends build and image jobs to each service pipeline', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const ci = store.read('services/billing-api/.gitlab-ci.yml')!;
    expect(ci).toContain('"$[[ inputs.unit ]]:test":');
    expect(ci).toContain('"$[[ inputs.unit ]]:build":');
    expect(ci).toContain('needs: ["$[[ inputs.unit ]]:test"]');
    expect(ci).toContain('"$[[ inputs.unit ]]:image:amd64":');
    expect(store.read('services/.gitlab-ci-service-base.yml')).toContain('needs: ["$[[ inputs.unit ]]:image:amd64", "$[[ inputs.unit ]]:image:arm64"]');
    expect(ci).toContain('extends: .scan');
    await runStack(store, stack());
    expect(store.read('services/billing-api/.gitlab-ci.yml')!.split(':image:amd64":').length - 1).toBe(1);
  });

  it('without gitlab-ci it only writes the container files', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ ci: false }));
    expect(result.errors).toEqual([]);
    expect(store.read('services/billing-api/Dockerfile')).not.toBeNull();
    expect(store.read('services/.gitlab-ci-service-base.yml')).toBeNull();
  });

  it('copies prisma schema and config into the image of a service that has them', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack({ prisma: true }));
    expect(result.errors).toEqual([]);
    const dockerfile = store.read('services/billing-api/Dockerfile')!;
    expect(dockerfile).toContain('COPY prisma ./prisma');
    expect(dockerfile).toContain('COPY package.json prisma.config.ts ./');
    expect(dockerfile).not.toContain('RUN ');
  });

  it('leaves prisma out of the image of a service genara/prisma wrote nothing for', async () => {
    const store = new MemoryStore();
    await runStack(store, stack({ prisma: true }));
    const dockerfile = store.read('services/worker/Dockerfile')!;
    expect(dockerfile).not.toContain('prisma');
    expect(dockerfile).toContain('COPY package.json ./');
  });

  it('leaves prisma out of the image without the prisma plugin', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const dockerfile = store.read('services/billing-api/Dockerfile')!;
    expect(dockerfile).not.toContain('prisma');
    expect(dockerfile).toContain('COPY package.json ./');
  });

  // A mixed project: the installation scopes say which framework renders which service.
  const mixed = (): StackInput => ({
    ...stack(),
    plugins: [...stack().plugins, fastapiDouble],
    specData: {
      ...specData,
      plugins: [
        { id: 'genara/nestjs', version: '1.18.0', configuration: {}, appliesTo: [{ type: 'service', id: 's1' }] },
        { id: 'genara/fastapi', version: '1.2.0', configuration: {}, appliesTo: [{ type: 'service', id: 's2' }] },
      ],
    } as never,
  });

  it('builds a FastAPI service in two stages on distroless Python', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, mixed());
    expect(result.errors).toEqual([]);

    const python = store.read('services/worker/Dockerfile')!;
    expect(python).toContain('FROM python:3.13-slim-trixie@sha256:');
    expect(python).toContain('FROM gcr.io/distroless/python3-debian13:nonroot@sha256:');
    expect(python).toContain('ENTRYPOINT ["python3", "-m", "app.main"]');
    expect(store.read('services/worker/.dockerignore')).toContain('__pycache__');
    expect(store.read('services/billing-api/Dockerfile')).toContain('distroless/nodejs24');
  });

  it('lets a FastAPI image wait on the tests, with no bun build job', async () => {
    const store = new MemoryStore();
    await runStack(store, mixed());
    const ci = store.read('services/worker/.gitlab-ci.yml')!;
    expect(ci).toContain('image: python:3.13-slim-trixie@sha256:');
    expect(ci).not.toContain(':build":');
    expect(ci.split('needs: ["$[[ inputs.unit ]]:test"]').length - 1).toBe(2);
    expect(store.read('services/billing-api/.gitlab-ci.yml')).toContain(':build":');
  });

  it('writes no Dockerfile for a service that no framework plugin renders', async () => {
    const store = new MemoryStore();
    const base = mixed();
    const plugins = (base.specData as unknown as { plugins: { appliesTo: unknown[] }[] }).plugins;
    plugins[1]!.appliesTo = [];
    const result = await runStack(store, base);
    expect(result.errors).toEqual([]);
    expect(store.read('services/worker/Dockerfile')).toBeNull();
    expect(store.read('services/billing-api/Dockerfile')).toContain('distroless/nodejs24');
  });

  it('renders both Dockerfiles from the runtime profiles, line for line', async () => {
    const store = new MemoryStore();
    await runStack(store, mixed());
    expect(store.read('services/billing-api/Dockerfile')).toBe(`# syntax=docker/dockerfile:1
# COPY-only runtime image; the build happens in CI, distroless has no shell for RUN.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
ENV NODE_ENV=production
WORKDIR /app
COPY node_modules ./node_modules
COPY package.json ./
COPY dist ./dist
USER 65532
CMD ["dist/src/main"]
`);
    expect(store.read('services/worker/Dockerfile')).toBe(`# syntax=docker/dockerfile:1
FROM python:3.13-slim-trixie@sha256:e48f59cdba69a3cbd9ed2cf0f348d90d45a8d350d98134cf1070bc106ee9ed90 AS build
WORKDIR /build
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --no-compile --target /build/deps -r requirements.txt

FROM gcr.io/distroless/python3-debian13:nonroot@sha256:6c4cb3bfa4b555429dd19541796a6ba6b30c84675b460bd0bd5072f7d5bdae71
ENV PYTHONPATH=/app/deps PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY --from=build /build/deps ./deps
COPY app ./app
USER 65532
ENTRYPOINT ["python3", "-m", "app.main"]
`);
  });

  it('quotes an ENV value with whitespace', async () => {
    const runtime = (fastapiManifestJson as { contributes: { runtime: { container: { env: Record<string, string> } } } }).contributes.runtime;
    const quoted = double({
      ...fastapiManifestJson,
      contributes: { runtime: { ...runtime, container: { ...runtime.container, env: { ...runtime.container.env, GREETING: 'hello world' } } } },
    });
    const store = new MemoryStore();
    await runStack(store, { ...mixed(), plugins: [...stack().plugins, quoted] });
    expect(store.read('services/worker/Dockerfile')).toContain(
      'ENV PYTHONPATH=/app/deps PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 GREETING="hello world"\n',
    );
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(mixed());
    await assertDeterministic(stack());
    await assertDeterministic(stack({ prisma: true }));
  });

  it('rewrites the Dockerfile when the service itself changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    store.write('services/billing-api/Dockerfile', '# hand-edited\n');

    await runStack(store, {
      ...stack(),
      specData: {
        ...specData,
        services: {
          ...specData.services,
          s1: { ...specData.services!.s1, description: 'Updated.' } as never,
        },
      } as never,
    });

    expect(store.read('services/billing-api/Dockerfile')).not.toBe('# hand-edited\n');
  });
});
