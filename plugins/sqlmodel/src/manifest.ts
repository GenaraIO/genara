import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { RECOGNIZES } from './recognizes';
import {
  IMPORTS,
  IMPORTS_BY_TYPE,
  LANGUAGE,
  SELECTOR,
  SHAPE,
  SQLMODEL_FORMATS,
  SQLMODEL_TYPES,
  STYLE,
  type SpecTypeId,
} from './types';

type SqlModelTypeMappings = Record<
  SpecTypeId,
  Record<typeof SELECTOR, { type: string; imports?: string[] }>
>;

// The cast is the honest one: `Object.fromEntries` returns an index signature and cannot know
// that the keys are exactly SpecTypeId, which is what the committed plugin.json is compared to.
const typeMappings = Object.fromEntries(
  Object.entries(SQLMODEL_TYPES).map(([id, type]) => {
    const imports = IMPORTS_BY_TYPE[id as SpecTypeId];
    return [id, { [SELECTOR]: imports === undefined ? { type } : { type, imports } }];
  }),
) as unknown as SqlModelTypeMappings;

const constraintMappings = Object.fromEntries(
  Object.entries(SQLMODEL_FORMATS).map(([key, mapping]) => [key, { [SELECTOR]: mapping }]),
);

/** What plugin.json holds. `bun run manifest` writes it; tests/manifest.test.ts keeps the two equal. */
export const manifestSource = {
  manifestVersion: 2,
  id: 'genara/sqlmodel',
  version: '1.22.0',
  displayName: 'SQLModel',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'Generates each data type as a SQLModel model — the base a SQLModel table builds on, without being one.',
  vendor: 'Genara',
  category: 'validation',
  docsUrl: 'https://sqlmodel.tiangolo.com/',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['services/*/requirements.txt'],
  dependencies: {},
  extends: {},
  // Side by side like zod and valibot: a style is picked per data type, not per project — and a
  // FastAPI project really does hold both, its tables in SQLModel and its payloads in pydantic.
  compatibleWith: { 'genara/pydantic': '^1.0.0' },
  conflictsWith: [],
  target: 'service',
  appliesTo: ['service'],
  contributes: {
    detect: { files: ['pyproject.toml', 'requirements.txt'], dependencies: ['sqlmodel'] },
    typeMappings,
    constraintMappings,
    modelDeclaration: {
      id: STYLE,
      strategy: STYLE,
      language: LANGUAGE,
      imports: IMPORTS,
      ...SHAPE,
      validation: 'schema',
      schemaExpression: '{TypeName}',
    },
    declarationStyles: [
      {
        id: STYLE,
        label: 'SQLModel model',
        description: 'A Python class that validates at runtime; a table can inherit from it.',
        badge: 'SQLMODEL',
        imports: IMPORTS,
      },
    ],
  },
  recognizes: RECOGNIZES,
};

const parsed = parseManifestV2(manifestSource);
if (!parsed.ok) throw new Error(`genara/sqlmodel manifest: ${parsed.errors.join('; ')}`);

export const manifest: PluginManifestV2 = parsed.manifest;
