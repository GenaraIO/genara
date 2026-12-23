import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/spec-docs',
  version: '0.15.0',
  displayName: 'Architecture document',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'docs/ARCHITECTURE.md rendered from the spec: services, their endpoints, the data types, the events and who may call whom — always current, because it is generated.',
  vendor: 'Genara',
  category: 'foundation',
  docsUrl: 'https://mermaid.js.org/syntax/flowchart.html',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['docs/ARCHITECTURE.md'],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  contributes: {},
});

export default manifestSource;
