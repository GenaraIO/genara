import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { RECOGNIZES } from './recognizes';
import { IMPORTS, IMPORTS_BY_TYPE, LANGUAGE, PYDANTIC_CONSTRAINTS, PYDANTIC_TYPES, SELECTOR, SHAPE, STYLE } from './types';

const typeMappings = Object.fromEntries(
  Object.entries(PYDANTIC_TYPES).map(([id, type]) => {
    const imports = IMPORTS_BY_TYPE[id as keyof typeof PYDANTIC_TYPES];
    return [id, { [SELECTOR]: imports === undefined ? { type } : { type, imports } }];
  }),
);

const constraintMappings = Object.fromEntries(
  Object.entries(PYDANTIC_CONSTRAINTS).map(([key, mapping]) => [key, { [SELECTOR]: mapping }]),
);

/** What plugin.json holds. `bun run manifest` writes it; tests/manifest.test.ts keeps the two equal. */
export const manifestSource = {
  manifestVersion: 2,
  id: 'genara/pydantic',
  version: '1.24.0',
  displayName: 'Pydantic',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'Generates each data type as a Pydantic BaseModel — the first declaration style outside TypeScript.',
  vendor: 'Genara',
  category: 'validation',
  docsUrl: 'https://docs.pydantic.dev/',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['services/*/requirements.txt'],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: [],
  target: 'service',
  appliesTo: ['service'],
  contributes: {
    detect: { files: ['pyproject.toml', 'requirements.txt'], dependencies: ['pydantic', 'fastapi'] },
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
        label: 'Pydantic model',
        description: 'A Python class that validates at runtime; the type annotation IS the schema.',
        badge: 'PYDANTIC',
        imports: IMPORTS,
      },
    ],
  },
  recognizes: RECOGNIZES,
};

const parsed = parseManifestV2(manifestSource);
if (!parsed.ok) throw new Error(`genara/pydantic manifest: ${parsed.errors.join('; ')}`);

export const manifest: PluginManifestV2 = parsed.manifest;
