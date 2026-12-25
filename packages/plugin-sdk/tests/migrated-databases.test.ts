import { describe, expect, it } from 'bun:test';
import { withDatabase } from './fixtures/spec-helpers.js';
import { MINI_SPEC } from './fixtures/mini-spec.js';
import type { ProjectSpecification } from '@genara-io/model';
import { pickMigratedDatabases, pruneMigratedDatabases } from '../src/migrated-databases.js';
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

const withPlugins = (prismaServices: string[] | undefined, alembicScope?: string[]): ProjectSpecification =>
  ({
    ...SPEC,
    plugins: [
      ...(prismaServices ? [{ id: 'genara/prisma', version: '1.0.0', enabled: true, serviceIds: prismaServices, configuration: {} }] : []),
      { id: 'genara/alembic', version: '1.0.0', enabled: true, serviceIds: [], configuration: {}, ...(alembicScope ? { databaseIds: alembicScope } : {}) },
    ],
  }) as unknown as ProjectSpecification;

const listNames = (ctx: Parameters<typeof pickMigratedDatabases>[0]): string[] => pickMigratedDatabases(ctx, 'genara/alembic').map((database) => database.name);
const buildPlugins = (...ids: string[]) => ({ has: (id: string) => ids.includes(id) }) as never;

describe('pickMigratedDatabases', () => {
  it('takes nothing without genara/alembic in the stack', () => {
    expect(listNames({ specData: withPlugins(undefined), plugins: buildPlugins('genara/prisma') })).toEqual([]);
  });

  it('takes every relational database without Prisma, MongoDB never', () => {
    expect(listNames({ specData: withPlugins(undefined), plugins: buildPlugins('genara/alembic') })).toEqual(['idle', 'orders', 'shared']);
  });

  it('leaves a database a Prisma service reads to this plugin when unscoped', () => {
    expect(listNames({ specData: withPlugins(['svc-mail']), plugins: buildPlugins('genara/alembic', 'genara/prisma') })).toEqual(['idle', 'orders']);
  });

  it('takes exactly its scope, and fails on a database in it that a Prisma service reads', () => {
    expect(listNames({ specData: withPlugins(['svc-mail'], ['db-orders']), plugins: buildPlugins('genara/alembic', 'genara/prisma') })).toEqual(['orders']);
    expect(() => listNames({ specData: withPlugins(['svc-mail'], ['db-orders', 'db-shared']), plugins: buildPlugins('genara/alembic', 'genara/prisma') })).toThrow(
      'genara/alembic is scoped to the database shared, but genara/prisma serves it to mail-api',
    );
    expect(() => pickMigratedDatabases({ specData: { ...withPlugins(['svc-mail']), plugins: [{ id: 'genara/prisma', version: '1.0.0', enabled: true, serviceIds: ['svc-mail'], configuration: {} }, { id: 'genara/goose', version: '1.0.0', enabled: true, configuration: {}, databaseIds: ['db-shared'] }] } as never, plugins: buildPlugins('genara/goose', 'genara/prisma') }, 'genara/goose')).toThrow('genara/goose is scoped to the database shared');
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
