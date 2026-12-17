import { describe, expect, test } from 'bun:test';
import { listOwnTables as listOwnTablesDatabases, planDatabaseEnums as planDatabases } from '../../io.genara.postgresql/src/schema';
import { listOwnTables as listOwnTablesPrisma, planDatabaseEnums as planPrisma } from '../../io.genara.prisma/src/postgres/schema';
import { listOwnTables as listOwnTablesSqlalchemy, planDatabaseEnums as planSqlalchemy } from '../../io.genara.sqlalchemy/src/enum-plan';
import { EDGE_ENUMS, EDGE_TABLES, ENUMS, TABLES } from '../../io.genara.sqlalchemy/tests/tables';

// io.genara.sqlalchemy and io.genara.prisma hold their own copies of the table and enum planning of io.genara.postgresql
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
