import { describe, expect, it } from 'bun:test';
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
import { asNestjs } from './_as-nestjs';
import module from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(asNestjs(raw));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

const stack = (): StackInput => ({
  plugins: [
    { manifest, module },
  ],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData: MINI_SPEC,
});

describe('genara/nestjs', () => {
  it('renders the service skeleton from the template', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    for (const path of [
      'services/billing-api/package.json',
      'services/billing-api/tsconfig.json',
      'services/billing-api/src/app.module.ts',
      'services/billing-api/src/main.ts',
      'services/billing-api/src/billing-api.controller.ts',
      'services/billing-api/src/billing-api.service.ts',
      'services/billing-api/src/dto/invoice.dto.ts',
    ]) {
      expect(store.read(path)).not.toBeNull();
    }
  });

  it('writes no @nestjs/swagger anywhere; genara/swagger adds it', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(Object.entries(store.snapshot()).filter(([, content]) => content.includes('@nestjs/swagger')).map(([path]) => path)).toEqual([]);
  });

  it('builds to dist/src/main and starts from there, with or without prisma next to src', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(JSON.parse(store.read('services/billing-api/tsconfig.build.json')!).exclude).toContain('**/*.test.ts');
    const run = store.read('services/billing-api/README.md')!;
    expect(run).toContain('Write the logic in `src/billing-api.service.ts`');
    // From the project root, so that work on the whole project does not end up in the folder of one service.
    expect(run).toContain('cd services/billing-api\nbun install\nbun run build\nbun run start:prod');
    expect(run).toContain('bun run test');
    const tsconfig = JSON.parse(store.read('services/billing-api/tsconfig.json')!);
    expect(tsconfig.compilerOptions.rootDir).toBe('./');
    expect(tsconfig.compilerOptions.outDir).toBe('./dist');
    // Map.groupBy and the rest of ES2024, which Node 24 and Bun have.
    expect(tsconfig.compilerOptions.target).toBe('ES2024');
    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.scripts['start:prod']).toBe('node dist/src/main');
  });

  it('takes over neither prisma nor lint files and no regex sidecars', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    for (const path of [
      'services/billing-api/prisma/schema.prisma',
      'services/billing-api/prisma.config.ts',
      'services/billing-api/src/prisma.service.ts',
      'services/billing-api/.prettierrc',
      'services/billing-api/eslint.config.mjs',
    ]) {
      expect(store.read(path)).toBeNull();
    }
    expect(store.list().some((path) => path.endsWith('.regex'))).toBe(false);
  });

  it('strips prisma from app.module.ts and foreign tooling from package.json', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());

    const appModule = store.read('services/billing-api/src/app.module.ts')!;
    expect(appModule).not.toContain('PrismaService');
    expect(appModule).toContain('providers: [BillingApiService]');

    const serviceClass = store.read('services/billing-api/src/billing-api.service.ts')!;
    expect(serviceClass).not.toContain('PrismaService');
    expect(serviceClass).toContain('constructor() {}');

    const pkg = JSON.parse(store.read('services/billing-api/package.json')!);
    expect(pkg.dependencies['@prisma/client']).toBeUndefined();
    expect(pkg.dependencies['@nestjs/core']).toBeDefined();
    expect(pkg.devDependencies.eslint).toBeUndefined();
    expect(pkg.scripts['prisma:migrate']).toBeUndefined();
    expect(pkg.scripts.build).toBe('nest build');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });

  it('rewrites the guard when the service itself changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    store.write('services/billing-api/src/billing-api.guard.ts', '// hand-edited\n');

    await runStack(store, {
      ...stack(),
      specData: {
        ...MINI_SPEC,
        services: {
          ...MINI_SPEC.services,
          'svc-api': { ...MINI_SPEC.services['svc-api'], description: 'Updated.' },
        },
      } as never,
    });

    expect(store.read('services/billing-api/src/billing-api.guard.ts')).not.toBe('// hand-edited\n');
  });

  it('names each handler with its route and answer in the README, a line each, and leaves the fields to the model', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const readme = store.read('services/billing-api/README.md')!;
    const controller = store.read('services/billing-api/src/billing-api.controller.ts')!;
    // A line of the README such as - `GET /invoices`: `listInvoices(id: string)` answers 200.
    const handlers = [...readme.matchAll(/^- `[A-Z]+ \/.*`: `(\w+)\(.*\)` answers \d{3}/gm)].map((match) => match[1]!);
    expect(handlers).toHaveLength(controller.split('Your code comes here').length - 1);
    for (const handler of handlers) expect(controller).toContain(`${handler}(`);
    expect(readme).not.toContain('`Invoice`: `{');
    expect(readme).toContain('listens on `PORT` (3020 without it)');
    expect(readme).not.toContain('undefined');
  });

  it('rewrites the README when one of its endpoints changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    store.write('services/billing-api/README.md', '# hand-edited\n');

    await runStack(store, {
      ...stack(),
      specData: {
        ...MINI_SPEC,
        endpoints: {
          ...MINI_SPEC.endpoints,
          'e-1': { ...MINI_SPEC.endpoints['e-1'], description: 'Lists all invoices.' },
        },
      } as never,
    });

    const readme = store.read('services/billing-api/README.md')!;
    expect(readme).not.toBe('# hand-edited\n');
    expect(readme).toContain('Lists all invoices.');
  });
});
