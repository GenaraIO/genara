import { describe, expect, it } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import committed from '../schema/plugin-manifest.schema.json';
import {
  PATH_PATTERN,
  RANGE_PATTERN,
  SEMVER_PATTERN,
  pluginManifestJsonSchema,
} from '../src/json-schema';
import { parseManifestV2 } from '../src/manifest';

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(committed);

/** What the editor says and what the parser says, side by side. */
const verdicts = (manifest: unknown) => ({
  editor: validate(manifest) === true,
  parser: parseManifestV2(manifest).ok,
});

const base = {
  manifestVersion: 2,
  id: 'genara/hello',
  version: '1.0.0',
  displayName: 'Hello',
  description: 'A test plugin.',
  vendor: 'Genara',
  engines: { genara: '^2.0.0' },
  main: 'src/apply.ts',
};

const declarative = {
  ...base,
  $schema: '../../libraries/plugin-sdk/schema/plugin-manifest.schema.json',
  category: 'validation',
  docsUrl: 'https://zod.dev/',
  engines: { genara: '^2.0.0', spec: '^8.0.0' },
  ownedPaths: [],
  dependencies: { 'genara/nestjs-service': '^1.0.0' },
  extends: {},
  compatibleWith: { 'genara/class-validator': '>=1 <2' },
  conflictsWith: ['genara/valibot'],
  target: 'service',
  contributes: {
    options: [{ key: 'strict', label: 'Strict', kind: 'boolean', default: true }],
    rules: [{ id: 'no-any', label: 'No any', description: '', default: 'warn' }],
    typeMappings: { STRING: { 'typescript+zod': { type: 'z.string()' } } },
    declarationStyles: [{ id: 'zod', label: 'Zod', description: '', badge: 'ZOD' }],
    modelDeclaration: {
      id: 'zod',
      strategy: 'zod',
      header: 'export const {typeName}Schema = z.object({',
      footer: '});',
      fieldLine: '  {name}: {type},',
      emptyBody: '',
      validation: 'schema',
      schemaExpression: '{typeName}Schema',
    },
  },
  recognizes: { kind: 'chain', module: 'zod', root: 'z' },
};

const catalogDir = fileURLToPath(new URL('../../../plugins/', import.meta.url));
const catalog = existsSync(catalogDir)
  ? [...new Bun.Glob('io.genara.*/plugin.json').scanSync({ cwd: catalogDir })].sort()
  : [];

describe('plugin-manifest.schema.json', () => {
  it('is the output of src/json-schema.ts (run `bun run json-schema` after a schema change)', () => {
    expect(committed).toEqual(pluginManifestJsonSchema() as typeof committed);
  });

  it('accepts what the parser accepts', () => {
    expect(verdicts(base)).toEqual({ editor: true, parser: true });
    expect(verdicts(declarative)).toEqual({ editor: true, parser: true });
    expect(verdicts({ ...base, engines: { templify: '^2.0.0' } })).toEqual({ editor: true, parser: true });
  });

  it('rejects what the parser rejects, including the refinements zod drops', () => {
    const broken: Record<string, unknown> = {
      'version is not x.y.z': { ...base, version: '1.0' },
      'version is a range': { ...base, version: '^1.0.0' },
      'engines.genara is not a range': { ...base, engines: { genara: 'latest' } },
      'engines.templify is not a range': { ...base, engines: { templify: 'latest' } },
      'engines.spec is not a range': { ...base, engines: { genara: '^2.0.0', spec: 'abc' } },
      'engines has neither genara nor templify': { ...base, engines: { spec: '^9.0.0' } },
      'engines has both genara and templify': {
        ...base,
        engines: { genara: '^2.0.0', templify: '^2.0.0' },
      },
      'dependency range is garbage': { ...base, dependencies: { 'genara/x': 'abc' } },
      'dependency id is not reverse-DNS': { ...base, dependencies: { zod: '^1.0.0' } },
      'conflictsWith holds a bare name': { ...base, conflictsWith: ['zod'] },
      'main traverses upwards': { ...base, main: '../evil.js' },
      'main is absolute': { ...base, main: '/abs.js' },
      'ownedPaths entry traverses': { ...base, ownedPaths: ['src/../../x'] },
      'id is capitalised': { ...base, id: 'Io.Genara.Hello' },
      'unknown top-level key': { ...base, extra: true },
      'unknown modelDeclaration key': {
        ...declarative,
        contributes: {
          modelDeclaration: { ...declarative.contributes.modelDeclaration, preview: {} },
        },
      },
      'target is neither project nor service': { ...base, target: 'library' },
      'option kind unknown': {
        ...base,
        contributes: { options: [{ key: 'k', label: 'K', kind: 'color', default: '' }] },
      },
      'docsUrl is not a URL': { ...base, docsUrl: 'zod.dev' },
    };

    for (const [reason, manifest] of Object.entries(broken)) {
      expect({ reason, ...verdicts(manifest) }).toEqual({ reason, editor: false, parser: false });
    }
  });

  it('range pattern covers every documented form', () => {
    const range = new RegExp(RANGE_PATTERN);
    for (const ok of ['^1.2.0', '~1.2.0', '>=1 <2', '1.x', '*', '5', '5.2.x', ' ^2.0.0 ', '>=1.2.0 <2.0.0']) {
      expect({ ok, matches: range.test(ok) }).toEqual({ ok, matches: true });
    }
    for (const bad of ['', 'abc', '^1', '~1.2', 'latest', '1.2.3-beta']) {
      expect({ bad, matches: range.test(bad) }).toEqual({ bad, matches: false });
    }
    expect(new RegExp(SEMVER_PATTERN).test('1.2.3')).toBe(true);
    expect(new RegExp(SEMVER_PATTERN).test('1.2')).toBe(false);
    expect(new RegExp(PATH_PATTERN).test('src/apply.ts')).toBe(true);
    expect(new RegExp(PATH_PATTERN).test('C:/x')).toBe(false);
  });

  it('documents every field an author has to fill in', () => {
    const properties = committed.properties as Record<string, { description?: string }>;
    for (const key of Object.keys(properties)) {
      expect({ key, described: typeof properties[key]?.description === 'string' }).toEqual({
        key,
        described: true,
      });
    }
  });

  // Skipped where the catalog is not checked out beside the SDK (an isolated package build).
  it.if(catalog.length > 0)('agrees with the parser on every catalog manifest', () => {
    expect(catalog.length).toBeGreaterThan(0);
    for (const file of catalog) {
      const manifest: unknown = JSON.parse(readFileSync(`${catalogDir}${file}`, 'utf8'));
      const { editor, parser } = verdicts(manifest);
      expect({ file, editor, parser }).toEqual({ file, editor: parser, parser });
      expect({ file, editor }).toEqual({ file, editor: true });
    }
  });
});
