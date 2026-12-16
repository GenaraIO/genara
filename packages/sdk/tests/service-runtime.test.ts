import { describe, expect, it } from 'bun:test';
import type { AppliedPluginInfo, PluginContext } from '../src/context';
import { parseManifestV2, type FrameworkRuntime, type LanguageRuntime, type PluginManifestV2, type RuntimeProfile } from '../src/manifest';
import { findServiceRuntime, mergeRuntime, rendersService } from '../src/service-runtime';

const runtime = (language: string): RuntimeProfile => ({
  language,
  detect: { files: ['package.json'], dependencies: ['@nestjs/core'] },
  toolchain: { name: 'bun', image: 'oven/bun:1.3.14', install: ['bun install --frozen-lockfile'] },
  test: { run: ['bun test'], junit: 'junit-unit.xml' },
  container: { strategy: 'dockerfile', image: 'distroless', copy: [{ source: 'dist', target: './dist' }], cmd: ['dist/src/main'], ignore: [] },
});

const manifest = (id: string, profile?: RuntimeProfile): PluginManifestV2 => {
  const parsed = parseManifestV2({
    manifestVersion: 2,
    id,
    version: '1.0.0',
    displayName: id,
    description: 'test double',
    vendor: 'Genara',
    engines: { genara: '^2.1.0' },
    main: 'src/apply.ts',
    contributes: profile === undefined ? {} : { runtime: profile },
  });
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return parsed.manifest;
};

type Installed = { id: string; enabled: boolean; serviceIds: string[] };

const buildContext = (manifests: PluginManifestV2[], installed?: Installed[], serviceId?: string) => {
  const infos: AppliedPluginInfo[] = manifests.map((entry) => ({ id: entry.id, version: entry.version, manifest: entry }));
  return {
    specData: (installed === undefined ? {} : { plugins: installed }) as PluginContext['specData'],
    serviceId,
    plugins: {
      has: (id: string) => infos.some((info) => info.id === id),
      get: (id: string) => infos.find((info) => info.id === id),
      all: () => infos,
    },
  };
};

const NEST = 'genara/nestjs-service';
const FASTAPI = 'genara/fastapi-service';

describe('rendersService', () => {
  it('takes the whole stack in a test run without installations', () => {
    const ctx = buildContext([manifest(NEST)], undefined, 's1');
    expect(rendersService(ctx, NEST)).toBe(true);
    expect(rendersService(ctx, FASTAPI)).toBe(false);
  });

  it('follows the installation scope, and an empty scope covers every service', () => {
    const ctx = buildContext(
      [manifest(NEST), manifest(FASTAPI)],
      [
        { id: NEST, enabled: true, serviceIds: [] },
        { id: FASTAPI, enabled: true, serviceIds: ['s2'] },
      ],
    );
    expect(rendersService(ctx, NEST, 's1')).toBe(true);
    expect(rendersService(ctx, FASTAPI, 's1')).toBe(false);
    expect(rendersService(ctx, FASTAPI, 's2')).toBe(true);
    expect(rendersService(ctx, FASTAPI)).toBe(false);
  });

  it('ignores a disabled installation', () => {
    const ctx = buildContext([manifest(FASTAPI)], [{ id: FASTAPI, enabled: false, serviceIds: [] }], 's1');
    expect(rendersService(ctx, FASTAPI)).toBe(false);
  });
});

describe('findServiceRuntime', () => {
  it('returns the profile of the one framework plugin that renders the service', () => {
    const ctx = buildContext([manifest('genara/zod'), manifest(NEST, runtime('typescript'))], undefined, 's1');
    expect(findServiceRuntime(ctx)).toEqual({ pluginId: NEST, runtime: runtime('typescript') });
  });

  it('returns nothing when no plugin with a profile renders the service', () => {
    expect(findServiceRuntime(buildContext([manifest(NEST)], undefined, 's1'))).toBeUndefined();
  });

  it('prefers the installation scoped to the service over an unscoped one', () => {
    const ctx = buildContext(
      [manifest(NEST, runtime('typescript')), manifest(FASTAPI, runtime('python'))],
      [
        { id: NEST, enabled: true, serviceIds: [] },
        { id: FASTAPI, enabled: true, serviceIds: ['s2'] },
      ],
    );
    expect(findServiceRuntime(ctx, 's2')?.pluginId).toBe(FASTAPI);
    expect(findServiceRuntime(ctx, 's1')?.pluginId).toBe(NEST);
  });

  it('refuses two framework plugins that both claim the service', () => {
    const ctx = buildContext([manifest(FASTAPI, runtime('python')), manifest(NEST, runtime('typescript'))], undefined, 's1');
    expect(() => findServiceRuntime(ctx)).toThrow(
      'service s1 is rendered by genara/fastapi-service and genara/nestjs-service; scope each framework plugin to the services it owns',
    );
  });
});

const PYTHON: LanguageRuntime = {
  language: 'python',
  toolchain: { name: 'pip', image: 'python:3.13', install: ['pip install -r requirements.txt'] },
  test: { run: ['python -m pytest'], junit: 'junit.xml' },
  container: {
    strategy: 'dockerfile',
    builder: { image: 'python:3.13', copy: ['requirements.txt'], run: ['pip install --target /build/deps -r requirements.txt'] },
    image: 'distroless/python3',
    env: { PYTHONPATH: '/app/deps', PYTHONUNBUFFERED: '1' },
    copy: [{ from: 'build', source: '/build/deps', target: './deps' }],
    ignore: ['.venv', '__pycache__'],
  },
};

const FASTAPI_PART: FrameworkRuntime = {
  language: 'python',
  detect: { files: ['requirements.txt'], dependencies: ['fastapi'] },
  container: {
    env: { PYTHONUNBUFFERED: '0' },
    copy: [{ source: 'app', target: './app' }, { from: 'build', source: '/build/deps', target: './deps' }],
    entrypoint: ['python3', '-m', 'app.main'],
    ignore: ['__pycache__', 'tests'],
  },
};

describe('mergeRuntime', () => {
  it('puts the framework part on top of the language defaults', () => {
    expect(mergeRuntime(FASTAPI_PART, PYTHON)).toEqual({
      language: 'python',
      detect: FASTAPI_PART.detect,
      toolchain: PYTHON.toolchain,
      test: PYTHON.test!,
      container: {
        strategy: 'dockerfile',
        builder: PYTHON.container.builder!,
        image: 'distroless/python3',
        env: { PYTHONPATH: '/app/deps', PYTHONUNBUFFERED: '0' },
        copy: [
          { from: 'build', source: '/build/deps', target: './deps' },
          { source: 'app', target: './app' },
        ],
        entrypoint: ['python3', '-m', 'app.main'],
        ignore: ['.venv', '__pycache__', 'tests'],
      },
    });
  });

  it('takes a complete framework profile on its own, as published before the split', () => {
    expect(mergeRuntime(runtime('typescript')).container.cmd).toEqual(['dist/src/main']);
  });

  it('names the missing language plugin', () => {
    expect(() => mergeRuntime(FASTAPI_PART)).toThrow('the python framework needs its language plugin');
  });

  it('wants exactly one of entrypoint and cmd', () => {
    expect(() => mergeRuntime({ ...FASTAPI_PART, container: { cmd: ['x'], entrypoint: ['y'] } }, PYTHON)).toThrow('exactly one of');
    expect(() => mergeRuntime({ ...FASTAPI_PART, container: {} }, PYTHON)).toThrow('exactly one of');
  });

  it('refuses a copy from the build stage without a builder', () => {
    const withoutBuilder: LanguageRuntime = { ...PYTHON, container: { ...PYTHON.container, builder: undefined } };
    expect(() => mergeRuntime(FASTAPI_PART, withoutBuilder)).toThrow('has no builder');
  });
});

describe('findServiceRuntime with a language plugin', () => {
  const language = (id: string, profile: LanguageRuntime): PluginManifestV2 => {
    const parsed = parseManifestV2({ ...manifest(id), contributes: { languageRuntime: profile } });
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    return parsed.manifest;
  };
  const framework = (): PluginManifestV2 => {
    const parsed = parseManifestV2({ ...manifest(FASTAPI), contributes: { runtime: FASTAPI_PART } });
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    return parsed.manifest;
  };

  it('merges the framework with the language plugin in the stack', () => {
    const ctx = buildContext([language('genara/python', PYTHON), framework()], undefined, 's1');
    expect(findServiceRuntime(ctx)?.runtime.container.image).toBe('distroless/python3');
  });

  it('refuses two language plugins for the same language', () => {
    const ctx = buildContext([language('genara/python', PYTHON), language('example/python', PYTHON), framework()], undefined, 's1');
    expect(() => findServiceRuntime(ctx)).toThrow('language python is described by example/python and genara/python');
  });
});

describe('contributes.runtime', () => {
  it('needs only language and detection from a framework', () => {
    expect(parseManifestV2({ ...manifest(NEST), contributes: { runtime: { language: 'typescript', detect: runtime('typescript').detect } } }).ok).toBe(true);
  });

  it('refuses a toolchain name that cannot name a CI template', () => {
    const parsed = parseManifestV2({
      ...manifest(NEST),
      contributes: { runtime: { ...runtime('typescript'), toolchain: { ...runtime('typescript').toolchain, name: 'Bun Install' } } },
    });
    expect(parsed.ok).toBe(false);
  });
});
