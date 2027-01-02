import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/contract-md',
  version: '0.10.0',
  displayName: 'Contract as Markdown',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'The specification as one Markdown contract, genara/CONTRACT.md, and a task file that tells your coding agent to check that the code implements every line of it.',
  vendor: 'Genara',
  category: 'foundation',
  docsUrl: 'https://github.com/genara-io/genara-oss',
  engines: { genara: '^2.7.0', spec: '^14.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['genara/CONTRACT.md', 'genara/tasks/verify-contract.md'],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  contributes: {},
});

export default manifestSource;
