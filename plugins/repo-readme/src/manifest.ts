import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/repo-readme',
  version: '0.8.1',
  displayName: 'Repository README',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'README.md at the repository root: the project name and description, the services as links and the folder layout. It is rewritten on every render.',
  vendor: 'Genara',
  category: 'foundation',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['README.md'],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  contributes: {},
});

export default manifestSource;
