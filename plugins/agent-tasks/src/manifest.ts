import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/agent-tasks',
  version: '0.12.0',
  displayName: 'Agent tasks',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'One Markdown file, genara/tasks/requirements.md, stating what the specification asks for. When it changes, your own coding agent carries out the difference.',
  vendor: 'Genara',
  category: 'foundation',
  docsUrl: 'https://www.prisma.io/docs/orm/prisma-migrate/workflows/development-and-production',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['genara/tasks/*.md'],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  contributes: {},
});

export default manifestSource;
