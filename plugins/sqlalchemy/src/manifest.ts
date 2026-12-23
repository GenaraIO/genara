import { defineManifest } from '@genara-io/plugin-sdk';

/** plugin.json is written from this (`bun run manifest`); tests/manifest.test.ts keeps the two equal. */
export const manifestSource = defineManifest({
  manifestVersion: 2,
  id: 'genara/sqlalchemy',
  version: '0.10.1',
  displayName: 'SQLAlchemy',
  icon: 'assets/icon.png',
  iconDark: 'assets/icon-dark.png',
  description:
    'SQLAlchemy 2.0 for a FastAPI service: the tables of every PostgreSQL database its workflows connect it to as declarative classes, an async engine per database and a session dependency. Migrations belong to the database, not the service.',
  vendor: 'Genara',
  category: 'persistence',
  docsUrl: 'https://docs.sqlalchemy.org/en/20/orm/declarative_tables.html',
  engines: { genara: '^2.6.0', spec: '^12.0.0' },
  main: 'src/apply.ts',
  ownedPaths: ['services/*/app/db/*.py', 'services/*/requirements.txt', 'services/*/.env-example'],
  dependencies: {
    'genara/fastapi': '^1.6.0',
    'genara/postgresql': '^2.17.0',
  },
  extends: {},
  compatibleWith: { 'genara/sqlmodel': '^1.0.0' },
  conflictsWith: [],
  target: 'service',
  contributes: {
    detect: { files: ['pyproject.toml', 'requirements.txt'], dependencies: ['sqlalchemy'] },
    persistence: [
      {
        id: 'postgresql',
        scope: 'relational',
        binding: 'database',
        name: 'PostgreSQL',
        mark: 'Pg',
        description: 'Relational tables in PostgreSQL, reached through SQLAlchemy 2.0 declarative classes and an async session per database.',
        tags: ['async', 'foreign keys'],
        library: { name: 'SQLAlchemy', detail: 'sqlalchemy 2 · asyncpg' },
      },
    ],
  },
  migratesFrom: [],
});

export default manifestSource;
