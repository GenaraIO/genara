import { describe, expect, it } from 'bun:test';
import { install, withDatabase } from './fixtures/spec-helpers.js';
import { MINI_SPEC } from './fixtures/mini-spec.js';
import type { ProjectSpecification } from '@genara-io/model';
import { describePrismaDatabases, pickMigratedDatabases, pruneMigratedDatabases } from '../src/migrated-databases.js';
import type { DatabaseFile } from '../src/apps.js';

// billing-api reaches `orders` and `shared`, mail-api reaches `shared`; `feeds` is MongoDB, `idle` has no service.
const at = '2026-01-01T00:00:00.000Z';
const base = structuredClone(MINI_SPEC) as unknown as Record<string, Record<string, unknown>>;
base.services!['svc-mail'] = { createdAt: at, updatedAt: at, id: 'svc-mail', name: 'mail-api' };
base.endpoints!['e-mail'] = { createdAt: at, updatedAt: at, id: 'e-mail', name: 'send', method: 'POST', path: '/mails', serviceId: 'svc-mail' };
const layered = [
  ['svc-api', 'orders'],
  ['svc-api', 'shared'],
  ['svc-mail', 'shared'],
  ['svc-api', 'idle'],
].reduce((spec, [service, name]) => withDatabase(spec, service!, name!), base as unknown as ProjectSpecification);
// idle keeps its tables but loses its connection: no service reaches it.
const connections = Object.fromEntries(Object.entries(layered.connections).filter(([, connection]) => connection.to.id !== 'db-idle'));
const flows = { ...layered.flows };
delete flows['f-idle-svc-api'];
const SPEC = withDatabase({ ...layered, connections, flows }, 'svc-api', 'feeds', 'readwrite', 'mongodb');

const EVERY = Object.keys(SPEC.databases ?? {});

const withPlugins = (prismaServices: string[] | undefined, alembicDatabases = EVERY): ProjectSpecification => ({
  ...SPEC,
  plugins: [...(prismaServices ? [install('genara/prisma', { service: prismaServices })] : []), install('genara/alembic', { database: alembicDatabases })],
});

const listNames = (ctx: Parameters<typeof pickMigratedDatabases>[0]): string[] => pickMigratedDatabases(ctx, 'genara/alembic').map((database) => database.name);
const buildPlugins = (...ids: string[]) => ({ has: (id: string) => ids.includes(id), get: (id: string) => (ids.includes(id) ? { id } : undefined) }) as never;

describe('pickMigratedDatabases', () => {
  it('takes nothing without genara/alembic in the stack', () => {
    expect(listNames({ specData: withPlugins(undefined), plugins: buildPlugins('genara/prisma') })).toEqual([]);
  });

  it('takes the relational databases it applies to, MongoDB never', () => {
    expect(listNames({ specData: withPlugins(undefined), plugins: buildPlugins('genara/alembic') })).toEqual(['idle', 'orders', 'shared']);
    expect(listNames({ specData: withPlugins(undefined, []), plugins: buildPlugins('genara/alembic') })).toEqual([]);
  });

  it('leaves a database a service reads through Prisma to Prisma, and says so', () => {
    const plugins = buildPlugins('genara/alembic', 'genara/prisma');
    const ctx = { specData: withPlugins(['svc-mail'], ['db-orders', 'db-shared']), plugins };
    expect(listNames(ctx)).toEqual(['orders']);
    expect(describePrismaDatabases(ctx, 'genara/alembic')).toEqual([
      'shared: genara/prisma migrates it for mail-api, so genara/alembic writes nothing for it; take the database out of genara/alembic',
    ]);
    expect(describePrismaDatabases({ specData: withPlugins(['svc-mail'], ['db-orders']), plugins }, 'genara/alembic')).toEqual([]);
  });
});

describe('pruneMigratedDatabases', () => {
  const group: DatabaseFile = { name: 'main', databaseIds: ['db-orders', 'db-shared'], members: ['orders', 'shared'], services: [] };
  const alone: DatabaseFile = { name: 'idle', databaseIds: ['db-idle'], members: ['idle'], services: [] };

  it('keeps every file without genara/alembic or genara/goose', () => {
    const files = [group, alone];
    expect(pruneMigratedDatabases({ specData: withPlugins(undefined), plugins: buildPlugins('genara/postgresql') }, files)).toBe(files);
  });

  it('takes a migrated database out of its group and drops a file left empty', () => {
    const ctx = { specData: withPlugins(undefined, ['db-orders', 'db-idle']), plugins: buildPlugins('genara/alembic') };
    expect(pruneMigratedDatabases(ctx, [group, alone])).toEqual([{ ...group, databaseIds: ['db-shared'], members: ['shared'] }]);
  });

  it('leaves a file untouched when none of its databases is migrated', () => {
    const ctx = { specData: withPlugins(undefined, ['db-idle']), plugins: buildPlugins('genara/alembic') };
    expect(pruneMigratedDatabases(ctx, [group, alone])).toEqual([group]);
  });
});
