import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/sqlite',
  version: '0.6.0',
  displayName: 'SQLite',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'The relational databases of the spec as SQLite files, for any language or ORM. The groups option says which databases share one file (all of them: a monolith); the others get a file each. Per file databases/<group>/ holds schema.sql, SQL migrations (the first, then one per sync), a migrate.sh for the sqlite3 shell and a Dockerfile.migrate. When io.genara.prisma deploys them, the SQL goes to databases/<group>/prisma/migrations. An enum column gets a CHECK.',
  vendor: 'Genara',
  category: 'persistence',
  docsUrl: 'https://www.sqlite.org/lang.html',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['databases/*/Dockerfile.migrate', 'databases/*/migrate.sh', 'databases/*/schema.sql', 'databases/*/migrations/migration_lock.toml', 'databases/*/prisma/migrations/migration_lock.toml'],
  appendPaths: ['databases/*/migrations/*/migration.sql', 'databases/*/prisma/migrations/*/migration.sql'],
  dependencies: {},
  extends: {},
  compatibleWith: {},
  conflictsWith: ['genara/monolith-sqlite', 'genara/monolith-postgres', 'genara/databases', 'genara/postgresql'],
  target: 'project',
  contributes: {
    options: [
      {
        key: 'groups',
        label: 'Database files',
        description: 'Databases that share one SQLite file. A database in no group has a file of its own, named after it.',
        kind: 'groups',
        of: 'databases',
        default: [],
        maxGroups: 20,
      },
    ],
    persistence: [
      {
        id: 'sqlite',
        scope: 'relational',
        binding: 'project',
        name: 'SQLite',
        mark: 'Sq',
        description: 'Relational tables in local SQLite files, one file per group of databases. No server to run; migrations are plain SQL.',
        tags: ['single file', 'offline', 'migrations'],
        library: { name: 'SQLite', detail: 'sqlite3 shell · SQL migrations' },
      },
    ],
  },
});

export default manifestSource;
