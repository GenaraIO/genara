import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listOwnTables as listOwnTablesDatabases, planDatabaseEnums as planDatabases } from '../../postgresql/src/schema';
import { listOwnTables as listOwnTablesPrisma, planDatabaseEnums as planPrisma } from '../../prisma/src/postgres/schema';
import { listOwnTables as listOwnTablesSqlalchemy, planDatabaseEnums as planSqlalchemy } from '../../sqlalchemy/src/enum-plan';
import { EDGE_ENUMS, EDGE_TABLES, ENUMS, TABLES } from '../../sqlalchemy/tests/tables';
import { CATALOG } from './catalog';

// sqlalchemy and prisma hold their own copies of the table and enum planning of genara/postgresql
// (a plugin imports no other plugin's code). These tests feed both copies the same specs, so a change in one shows up as a failure here.

type Tables = Parameters<typeof listOwnTablesDatabases>[1];
const cases: [string, Tables, Parameters<typeof planDatabases>[2]][] = [
  ['tables with enums', TABLES as unknown as Tables, ENUMS],
  ['edge tables and enums', EDGE_TABLES as unknown as Tables, EDGE_ENUMS],
  ['tables without enums', TABLES as unknown as Tables, {}],
  ['no tables', {}, ENUMS],
];

const databaseIds = (tables: Tables): string[] => [...new Set(Object.values(tables).map((table) => table.databaseId as string)), 'db-without-tables'];

describe('the enum plan copies agree', () => {
  for (const [name, tables, enums] of cases) {
    test(`${name}: same tables and same enum plan for every database`, () => {
      for (const databaseId of databaseIds(tables)) {
        expect(listOwnTablesSqlalchemy(databaseId, tables as never)).toEqual(listOwnTablesDatabases(databaseId, tables));
        expect(listOwnTablesPrisma(databaseId, tables as never)).toEqual(listOwnTablesDatabases(databaseId, tables));
        expect(planPrisma(databaseId, tables as never, enums as never).blocks).toBe(planDatabases(databaseId, tables, enums).blocks);

        const mine = planSqlalchemy(databaseId, tables as never, enums as never);
        const theirs = planDatabases(databaseId, tables, enums);
        expect(mine.blocks).toBe(theirs.blocks);
        for (const [tableId, table] of listOwnTablesDatabases(databaseId, tables)) {
          for (const column of table.columns) {
            const left = mine.useFor(tableId, column.name);
            const right = theirs.useFor(tableId, column.name);
            expect(left && { ...left, members: [...left.members] }).toEqual(right && { ...right, members: [...right.members] });
          }
        }
      }
    });
  }

  test('the comparison can fail: plans of different specs differ', () => {
    const mine = planSqlalchemy('db-orders', TABLES as never, ENUMS as never);
    const other = planDatabases('db-edge', EDGE_TABLES as unknown as Tables, EDGE_ENUMS);
    expect(mine.blocks).not.toBe(other.blocks);
  });
});

// These copies are whole files. genara/prisma has to name tables, relations and enums exactly as the SQL of the database plugin does.
const FILE_COPIES: [string, string][] = [
  ['sqlite/src/enums.ts', 'prisma/src/sqlite/enums.ts'],
  ['sqlite/src/plan.ts', 'prisma/src/sqlite/plan.ts'],
  ['postgresql/src/enums.ts', 'prisma/src/postgres/enums.ts'],
  ['postgresql/src/enums.ts', 'sqlalchemy/src/enums.ts'],
  // Every framework reads the callers of a route the same way, or a service would let in whom another refuses.
  ...['fastapi', 'nextjs', 'spring-boot'].map((name): [string, string] => ['nestjs/src/route-access.ts', `${name}/src/route-access.ts`]),
  // genara/nestjs writes the calls of the methods the brokers write.
  ...['kafka', 'nats'].map((name): [string, string] => ['nestjs/src/event-methods.ts', `${name}/src/event-methods.ts`]),
  // Every framework writes the same calls for the same connections.
  ...['nestjs', 'spring-boot'].map((name): [string, string] => ['fastapi/src/call-plan.ts', `${name}/src/call-plan.ts`]),
  // A NestJS project that changes from genara/swagger to genara/openapi keeps its controllers as they are.
  ...['add-import.ts', 'decorate.ts'].map((name): [string, string] => [`swagger/src/${name}`, `openapi/src/${name}`]),
  ['fastapi/src/service-check.ts', 'spring-boot/src/service-check.ts'],
  ['fastapi/src/service-calls.ts', 'spring-boot/src/service-calls.ts'],
];

describe('the copied files agree', () => {
  for (const [original, copy] of FILE_COPIES) {
    test(`${copy} is ${original}`, () => {
      expect(readFileSync(join(CATALOG, copy), 'utf8')).toBe(readFileSync(join(CATALOG, original), 'utf8'));
    });
  }
});
