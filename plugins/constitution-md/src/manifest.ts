import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/constitution-md',
  version: '0.10.0',
  displayName: 'Project constitution',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    "CONSTITUTION.md with the project's non-negotiable principles, written once on the first render and then left to you — it never reads the spec and is never overwritten.",
  vendor: 'Genara',
  category: 'foundation',
  docsUrl: 'https://github.github.io/spec-kit/',
  engines: { genara: '^2.6.0' },
  main: 'src/apply.ts',
  ownedPaths: ['CONSTITUTION.md'],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: ['genara/constitution'],
  target: 'project',
  contributes: {},
});

export default manifestSource;
