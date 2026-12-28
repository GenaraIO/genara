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
      'services/billing-api/src/invoices/invoices.controller.ts',
      'services/billing-api/src/invoices/invoices.service.ts',
      'services/billing-api/src/customers/customers.service.ts',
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
    expect(appModule).toContain('providers: [CustomersService, InvoicesService]');

    const serviceClass = store.read('services/billing-api/src/invoices/invoices.service.ts')!;
    expect(serviceClass).not.toContain('PrismaService');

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

  it('keeps the README to what the code does not say: the app, its commands and its environment', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const readme = store.read('services/billing-api/README.md')!;
    expect(readme.match(/^#+ .*/gm)).toEqual(['# billing-api', '## Run']);
    expect(readme).toContain('listens on `PORT`, 3020 without it, and on `HOST`, every address without it');
    expect(readme).not.toContain('undefined');
    expect(readme).not.toContain('listInvoices');
  });

  it('listens on HOST, or on every address without it', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    expect(store.read('services/billing-api/src/main.ts')).toContain("await app.listen(port, process.env.HOST ?? '');");
    expect(store.read('services/billing-api/.env-example')).toMatch(/^HOST=/m);
  });

  it('rewrites the README when the description of the service changes', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    store.write('services/billing-api/README.md', '# hand-edited\n');
    const [id, service] = Object.entries(MINI_SPEC.services)[0]!;
    await runStack(store, { ...stack(), specData: { ...MINI_SPEC, services: { ...MINI_SPEC.services, [id]: { ...service, description: 'Sends the invoices.' } } } as never });
    const readme = store.read('services/billing-api/README.md')!;
    expect(readme).not.toContain('# hand-edited');
    expect(readme).toContain('Sends the invoices.');
  });
});
