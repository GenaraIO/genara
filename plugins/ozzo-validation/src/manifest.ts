import { defineManifest } from '@genara-io/plugin-sdk';
import { GO_OZZO_CONSTRAINTS, GO_VOCABULARY, GO_WIRE_TAGS } from '@genara-io/plugin-sdk/declaration';

const STYLE = 'ozzo';
const SELECTOR = `go+${STYLE}`;

/** plugin.json is written from this (`bun run manifest`); tests/manifest.test.ts keeps the two equal. */
export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/ozzo-validation',
  version: '0.9.0',
  displayName: 'Go ozzo-validation',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'Generates each data type as a plain Go struct with a Validate() method: the rules as ozzo-validation code instead of tags. Gin calls Validate after the bind.',
  vendor: 'Genara',
  category: 'validation',
  docsUrl: 'https://pkg.go.dev/github.com/go-ozzo/ozzo-validation/v4',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: ['genara/go-ozzo-validation'],
  target: 'service',
  appliesTo: ['service'],
  contributes: {
    detect: { files: ['go.mod'], dependencies: ['github.com/go-ozzo/ozzo-validation/v4'] },
    typeMappings: Object.fromEntries(GO_VOCABULARY.map((type) => [type.id, { [SELECTOR]: type.mappings.go! }])),
    constraintMappings: Object.fromEntries(Object.entries(GO_OZZO_CONSTRAINTS).map(([key, mapping]) => [key, { [SELECTOR]: mapping }])),
    modelDeclaration: {
      id: STYLE,
      strategy: STYLE,
      language: 'go',
      header: 'type {TypeName} struct {',
      footer: '}',
      fieldLine: `\t{name} {type} \`${GO_WIRE_TAGS}\``,
      emptyBody: '',
      optionalMarker: ',omitempty',
      nullableTemplate: '*{type}',
    },
    declarationStyles: [
      {
        id: STYLE,
        label: 'ozzo-validation rules',
        description: 'A plain Go struct with a Validate() method; the rules are code, not tags.',
        badge: 'OZZO',
      },
    ],
  },
});

export default manifestSource;
