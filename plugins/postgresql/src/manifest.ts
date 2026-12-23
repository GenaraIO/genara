import { defineManifest } from '@genara-io/plugin-sdk';

export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/postgresql',
  version: '2.19.0',
  displayName: 'PostgreSQL',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'The relational databases of the spec as plain PostgreSQL SQL, for any language or ORM. The groups option says which databases share one PostgreSQL database; the others get one each. Per database databases/<group>/ holds schema.sql, SQL migrations (the first, then one per sync), a migrate.sh for psql, a Dockerfile.migrate and, with io.genara.gitlab-ci-yml, a pipeline that checks the SQL. io.genara.prisma may deploy it instead; alembic or goose take their own databases.',
  vendor: 'Genara',
  category: 'persistence',
  docsUrl: 'https://www.postgresql.org/docs/current/ddl.html',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['databases/*/Dockerfile.migrate', 'databases/*/migrate.sh', 'databases/*/schema.sql', 'databases/*/migrations/migration_lock.toml', 'databases/*/.gitlab-ci.yml'],
  appendPaths: ['databases/*/migrations/*/migration.sql'],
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
        label: 'PostgreSQL databases',
        description: 'Databases that share one PostgreSQL database. A database in no group has one of its own, named after it.',
        kind: 'groups',
        of: 'databases',
        default: [],
        maxGroups: 20,
      },
      {
        key: 'version',
        label: 'PostgreSQL version',
        description:
          'The PostgreSQL the helm chart runs through CloudNativePG, the CI check of the SQL starts and the migrate image carries psql for. One pinned minor per major.',
        changeWarning:
          'A new major is a major upgrade of the running database: CloudNativePG stops every instance and runs pg_upgrade offline, so the whole cluster is unreachable until it ends. Afterwards take a new base backup and give barman a new serverName; point-in-time recovery does not cross majors. There is no way back to an older major.',
        kind: 'enum',
        default: '17.12',
        values: [
          { value: '15.20', label: 'PostgreSQL 15.20' },
          { value: '16.16', label: 'PostgreSQL 16.16' },
          { value: '17.12', label: 'PostgreSQL 17.12' },
          { value: '18.7', label: 'PostgreSQL 18.7' },
          { value: '19.0', label: 'PostgreSQL 19.0', description: 'The migrate image is based on Alpine 3.25, the first Alpine with a PostgreSQL 19 client.' },
        ],
      },
    ],
    databaseLayout: { kinds: ['relational'] },
    persistence: [
      {
        id: 'postgresql',
        scope: 'relational',
        binding: 'project',
        name: 'PostgreSQL',
        mark: 'Pg',
        description: 'Relational tables in PostgreSQL, one database per group of databases. Migrations are plain SQL, applied with psql.',
        tags: ['foreign keys', 'migrations', 'enum types'],
        library: { name: 'PostgreSQL', detail: 'psql · SQL migrations' },
        listTypes: [
          {
            id: 'array',
            name: 'PostgreSQL array',
            elementTypes: ['text', 'uuid', 'integer', 'bigint', 'boolean', 'decimal', 'float8', 'timestamptz', 'date', 'jsonb', 'bytea'],
          },
        ],
      },
    ],
  },
});

export default manifestSource;
