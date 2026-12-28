import { describe, expect, test } from 'bun:test';
import { MemoryStore, renderProject } from '@genara-io/engine';
import type { ProjectSpecification } from '@genara-io/model';
import { listDefaultElements, listProjectElements } from '@genara-io/plugin-sdk';
import { installAll, workloadsOf } from '@genara-io/plugin-testing';
import { threeServiceSpec } from '../../nestjs/tests/fixture';
import { listPluginIds, loadPlugin } from './catalog';

// Whole projects with nearly every plugin at once, genara/openapi or genara/swagger, which exclude each other: what comes out has to be right, or a person has to take it out again.
type Project = { without: string[]; scopes?: Record<string, string[]>; workload?: boolean };

const PYTHON = ['fastapi', 'pydantic', 'sqlalchemy', 'sqlmodel'];
const PROJECTS: Record<string, Project> = {
  'a service each in TypeScript, Python and Java': {
    without: ['nextjs', 'sqlite', 'usage', 'commander', 'sqlmodel', 'valibot', 'class-validator', 'biome', 'mongodb', 'mongoose', 'k3s', 'swagger'],
    scopes: { nestjs: ['svc-api'], fastapi: ['svc-report'], pydantic: ['svc-report'], sqlalchemy: ['svc-report'], 'spring-boot': ['svc-web'] },
  },
  'one workload of three services': {
    without: [...PYTHON, 'spring-boot', 'commander', 'usage', 'nextjs', 'valibot', 'class-validator', 'biome', 'postgresql', 'mongodb', 'mongoose', 'k3s', 'swagger'],
    workload: true,
  },
  'servers next to a command line': {
    without: [...PYTHON, 'spring-boot', 'nextjs', 'zod', 'valibot', 'prettier', 'sqlite', 'k3s', 'openapi'],
    scopes: { nestjs: ['svc-api', 'svc-web'], commander: ['svc-report'] },
  },
};

// Words of a text that waits for somebody to replace or remove it.
const WAITING = /\b(todo|fixme|not implemented|your code|replace me|change ?me|lorem|hello world)\b/i;

async function render({ without, scopes = {}, workload }: Project): Promise<MemoryStore> {
  const spec = structuredClone(threeServiceSpec()) as ProjectSpecification;
  // An answer of a type that is gone, which the fixture has for the tests of genara/nestjs.
  delete (spec.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
  if (workload) spec.workloads = workloadsOf([{ name: 'app', serviceIds: Object.keys(spec.services) }]);
  const plugins = await Promise.all(listPluginIds().filter((id) => !without.includes(id)).map(loadPlugin));
  const entries = plugins.map(({ manifest }) => {
    const chosen = scopes[manifest.id.replace('genara/', '')];
    return {
      id: manifest.id,
      version: manifest.version,
      configuration: { options: manifest.id === 'genara/docker-compose' ? { acknowledgeDowngrade: true } : {}, rules: {} },
      ...(chosen ? { appliesTo: listDefaultElements(manifest, { ...listProjectElements(spec), service: chosen }) } : {}),
    };
  });
  const specData = installAll({ ...spec, plugins: entries }, plugins) as ProjectSpecification;
  const store = new MemoryStore();
  expect((await renderProject(store, { plugins, specData })).errors).toEqual([]);
  return store;
}

describe.each(Object.entries(PROJECTS))('%s', (_name, project) => {
  test('renders with nothing to take out again', async () => {
    const store = await render(project);
    const files = store.list().filter((path) => !path.startsWith('.genara/'));
    // An empty __init__.py makes a folder a Python package.
    expect(files.filter((path) => store.read(path)!.trim() === '' && !path.endsWith('/__init__.py'))).toEqual([]);
    expect(files.filter((path) => WAITING.test(store.read(path)!))).toEqual([]);
  });

  test('a plugin on top of a framework stays with the services of that framework', async () => {
    const store = await render(project);
    const typescript = (dir: string): boolean => store.read(`${dir}/package.json`) !== null;
    const dirs = [...new Set(store.list().filter((path) => path.startsWith('services/') && path.split('/').length > 2).map((path) => path.split('/').slice(0, 2).join('/')))];
    for (const dir of dirs) {
      const other = ['pom.xml', 'requirements.txt'].some((file) => store.read(`${dir}/${file}`) !== null);
      expect([dir, typescript(dir) && other]).toEqual([dir, false]);
    }
  });
});
