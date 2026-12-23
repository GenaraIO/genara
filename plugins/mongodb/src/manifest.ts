import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/mongodb',
  version: '2.19.0',
  displayName: 'MongoDB',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'The document databases of the spec as MongoDB, for any language or ODM. The groups option says which databases share one MongoDB database; the others get one each. Per database databases/<group>/ holds collections.json (validator and indexes per collection, enum fields as allowed values), a migrate.mjs that makes the database match it on every deploy, its package.json, a Dockerfile.migrate and, with io.genara.gitlab-ci-yml, its own pipeline.',
  vendor: 'Genara',
  category: 'persistence',
  docsUrl: 'https://www.mongodb.com/docs/manual/core/schema-validation/',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: [
    'databases/*/collections.json',
    'databases/*/migrate.mjs',
    'databases/*/package.json',
    'databases/*/README.md',
    'databases/*/Dockerfile.migrate',
    'databases/*/.gitlab-ci.yml',
  ],
  dependencies: {},
  // gitlab-ci writes the base pipeline the database pipeline includes.
  extends: { 'genara/gitlab-ci-yml': '^1.7.0' },
  compatibleWith: {},
  conflictsWith: [],
  target: 'project',
  contributes: {
    options: [
      {
        key: 'groups',
        label: 'MongoDB databases',
        description: 'Databases that share one MongoDB database. A database in no group has one of its own, named after it.',
        kind: 'groups',
        of: 'databases',
        default: [],
        maxGroups: 20,
      },
    ],
    databaseLayout: { kinds: ['collection'] },
    persistence: [
      {
        id: 'mongodb',
        scope: 'collection',
        binding: 'project',
        name: 'MongoDB',
        mark: 'Mg',
        description: 'Document collections in MongoDB, one database per group of databases, validators and indexes applied by a migrate script on every deploy.',
        tags: ['embedded docs', 'indexes', 'validation'],
        library: { name: 'MongoDB', detail: 'mongodb driver · migrate.mjs' },
      },
    ],
  },
});

export default manifestSource;
