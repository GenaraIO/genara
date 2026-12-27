import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, type StackInput, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { buildCommandName, buildRoutePath } from '../src/render';
import monolithManifestJson from '@genara/nestjs/plugin.json';
import monolithModule from '@genara/nestjs/src/apply';
import { threeServiceSpec } from '../../nestjs/tests/fixture';

type ProjectSpecification = PluginContext['specData'];

// The whole project as one app: genara/nestjs with a group that holds every service, in services/app.
const rootApp = (specData: ProjectSpecification): ProjectSpecification =>
  ({
    ...specData,
    workloads: workloadsOf([{ name: 'app', serviceIds: Object.keys(specData.services ?? {}) }]),
    plugins: [
      ...((specData as { plugins?: unknown[] }).plugins ?? []),
      { id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] },
    ],
  }) as ProjectSpecification;

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

// The fixture's web-frontend plays the UI service; reporting plays the CLI service.
const spec = (): ProjectSpecification => {
  const data = threeServiceSpec();
  data.endpoints['e-web']!.path = '/projects/:projectId';
  data.endpoints['e-web']!.name = 'showProject';
  data.endpoints['e-refresh']!.name = 'genara refresh';
  return data;
};

const stack = (specData: ProjectSpecification = spec()): StackInput => ({
  plugins: [
    { manifest: load(monolithManifestJson), module: monolithModule },
    { manifest: load(manifestJson), module, config: { options: { uiService: 'web-frontend', cliService: 'reporting' } } },
  ],
  services: [],
  spec: stubSpec(),
  specData: rootApp(specData),
});

async function render(): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, stack());
  expect(result.errors).toEqual([]);
  return store;
}

describe('buildRoutePath', () => {
  it('turns a path parameter into a Next folder and the root into nothing', () => {
    expect(buildRoutePath('/projects/:projectId/services')).toBe('projects/[projectId]/services');
    expect(buildRoutePath('/')).toBe('');
  });
});

describe('buildCommandName', () => {
  it('drops the program word of the endpoint name', () => {
    expect(buildCommandName({ name: 'genara plugin dev' } as never)).toBe('plugin dev');
    expect(buildCommandName({ name: 'genara serve' } as never)).toBe('serve');
  });
});

describe('genara/nextjs', () => {
  it('turns a GET endpoint of the UI service into a page that calls the service in-process', async () => {
    const store = await render();
    const page = store.read('services/app/src/app/projects/[projectId]/page.tsx')!;
    // No endpoint answers at /, so there is no page there.
    expect(store.read('services/app/src/app/page.tsx')).toBeNull();
    expect(page).toContain("from '../../../server/app'");
    expect(page).toContain("from '../../../web-frontend/projects/projects.service'");
    expect(page).toContain('getService<ProjectsService>("web-frontend/projects/projects.service")');
    expect(page).toContain(').showProject(');
    expect(page).toContain('export const dynamic');
  });

  it('links the pages without a parameter in the header, and nothing else', async () => {
    const data = spec();
    const store = new MemoryStore();
    await runStack(store, stack(data));
    expect(store.read('services/app/src/app/layout.tsx')).not.toContain('<a href=');
    data.endpoints['e-web']!.path = '/projects';
    const linked = new MemoryStore();
    await runStack(linked, stack(data));
    expect(linked.read('services/app/src/app/layout.tsx')).toContain('<a href="/projects">{"showProject"}</a>');
  });

  it('turns an endpoint an actor calls into a route handler and leaves the others out', async () => {
    const store = await render();
    const route = store.read('services/app/src/app/api/billing-api/customers/[id]/route.ts')!;
    expect(route).toContain('export async function GET(');
    expect(route).toContain('(await getService<CustomersService>("billing-api/customers/customers.service")).getCustomer((await context.params) as never)');
    expect(route).toContain("from '../../../../../server/app'");
    expect(store.list().some((path) => path.startsWith('services/app/src/app/') && path.includes('invoices'))).toBe(false);
  });

  it('merges the Next scripts and options into package.json and tsconfig.json', async () => {
    const store = await render();
    const pkg = JSON.parse(store.read('services/app/package.json')!) as { scripts: Record<string, string>; dependencies: Record<string, string> };
    expect(pkg.scripts.serve).toContain('next dev');
    expect(pkg.scripts.build).toContain('bun build --compile src/cli/main.ts');
    expect(pkg.dependencies.next).toBeDefined();
    expect(pkg.dependencies['@nestjs/core']).toBeDefined();
    const tsconfig = JSON.parse(store.read('services/app/tsconfig.json')!) as { compilerOptions: Record<string, unknown> };
    expect(tsconfig.compilerOptions.jsx).toBe('preserve');
    expect(tsconfig.compilerOptions.experimentalDecorators).toBe(true);
  });

  it('writes a command line with a serve command and one command per CLI endpoint', async () => {
    const store = await render();
    const main = store.read('services/app/src/cli/main.ts')!;
    expect(main).toContain('["refresh", "reporting/refresh/refresh.service", "genaraRefresh"],');
    expect(main).toContain("if (text === 'serve') return serve(flags);");
  });

  it('adds the Next entries once', async () => {
    const store = await render();
    const ignore = store.read('services/app/.gitignore')!;
    expect(ignore).toContain('\n# next\n');
    // The line .next/ on its own, once.
    expect(ignore.match(/^\.next\/$/gm)?.length).toBe(1);
    expect(ignore).toContain('next-env.d.ts');
    // Only the top-level data folder is ignored, never a source folder that happens to be named data.
    expect(ignore.split('\n')).toContain('/data/');
    expect(ignore.split('\n')).not.toContain('data/');
  });

  it('writes nothing without an app of genara/nestjs to join', async () => {
    const input = stack({ ...spec(), services: {}, endpoints: {}, functions: {}, connections: {} } as ProjectSpecification);
    const store = new MemoryStore();
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);
    expect(store.list().some((path) => path.includes('next.config.mjs'))).toBe(false);
  });

  it('renders the same tree twice', async () => {
    await assertDeterministic(stack());
  });
});
