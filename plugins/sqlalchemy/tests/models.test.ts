import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Table } from '@genara-io/model';
import { renderSchema } from '@genara/prisma/src/postgres/schema';
import { buildIndexName, renderModels } from '../src/models';
import { planDatabaseKeys, renderSession } from '../src/session';
import { findPython } from './python';
import { EDGE_ENUMS, EDGE_TABLES, ENUMS, TABLES } from './tables';

const at = '2026-01-01T00:00:00.000Z';

/** One table `t` in database `d` with an integer key and the given column. */
const withColumn = (column: object): Record<string, Table> =>
  ({
    t: { createdAt: at, updatedAt: at, databaseId: 'd', name: 't', columns: [{ id: 'c-id', name: 'id', type: 'integer', primaryKey: true }, column], foreignKeys: [] },
  }) as unknown as Record<string, Table>;

const renderDefault = (type: string, value: string): string => renderModels('d', 'd', withColumn({ name: 'value', type, default: value }));

describe('renderModels', () => {
  it('renders keys, defaults, a reserved column name and the enum', () => {
    const models = renderModels('db-orders', 'orders', TABLES, ENUMS);
    for (const line of [
      '    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)',
      '    class_: Mapped[str | None] = mapped_column("class", Text)',
      '    status: Mapped[str] = mapped_column(Enum("active", "gone", name="CustomerStatus"), server_default="active")',
      '    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())',
      '    price: Mapped[Decimal] = mapped_column(Numeric, server_default=text("0"))',
      '    tags: Mapped[list[str]] = mapped_column(ARRAY(Text))',
      '        ForeignKeyConstraint(["customer_id"], ["customer.id"], ondelete="CASCADE"),',
      '        Index("order_line_customer_id_idx", "customer_id"),',
      '        Index("order_line_due", text("due DESC")),',
      '    __table_args__ = (Index("customer_email_key", "email", unique=True),)',
    ]) {
      expect(models).toContain(line);
    }
    expect(models.startsWith('"""Tables of the orders database. Generated from Genara: change them there, not here."""\n\n')).toBe(true);
  });

  it('writes an enum default without its SQL quotes, which SQLAlchemy adds', () => {
    const enums = { e: { name: 'Status', kind: 'string' as const, members: [{ name: 'Active', value: 'active' }, { name: 'Gone', value: "it's gone" }] } };
    const render = (value: string) => renderModels('d', 'd', withColumn({ id: 'c-status', name: 'status', type: 'text', enumId: 'e', default: value }), enums);
    for (const value of ["'active'", 'active']) expect(render(value)).toContain('server_default="active")');
    for (const value of ["'it''s gone'", "it's gone"]) expect(render(value)).toContain(`server_default="it's gone")`);
  });

  it('keeps table and column names with upper-case letters', () => {
    const cased = withColumn({ id: 'c-at', name: 'createdAt', type: 'timestamptz' });
    cased.t!.name = 'UserProfile';
    const models = renderModels('d', 'd', cased);
    expect(models).toContain('class UserProfile(Base):\n    __tablename__ = "UserProfile"');
    expect(models).toContain('    createdAt: Mapped[datetime] = mapped_column(DateTime(timezone=True))');
  });

  it('sets the time of the last change in Python, on creation only without a default of its own', () => {
    const render = (name: string, more: object = {}) => renderModels('d', 'd', withColumn({ id: 'c-at', name, type: 'timestamptz', ...more }));
    expect(render('updated_at', { default: 'now()' })).toContain('server_default=func.now(), onupdate=lambda: datetime.now(UTC)');
    expect(render('updatedAt')).toContain('default=lambda: datetime.now(UTC), onupdate=lambda: datetime.now(UTC)');
    for (const other of [render('updated_on'), renderModels('d', 'd', withColumn({ id: 'c-at', name: 'updated_at', type: 'date' }))]) expect(other).not.toContain('onupdate');
  });

  it('writes every allowed default as it is: numbers, booleans, NULL, string literals with a cast, known functions', () => {
    expect(renderDefault('decimal', '-1.5')).toContain('server_default=text("-1.5")');
    expect(renderDefault('boolean', 'TRUE')).toContain('server_default=text("TRUE")');
    expect(renderDefault('text', 'NULL')).toContain('server_default=text("NULL")');
    expect(renderDefault('text', "'it''s'")).toContain(`server_default=text("'it''s'")`);
    expect(renderDefault('jsonb', "'{}'::jsonb")).toContain(`server_default=text("'{}'::jsonb")`);
    for (const call of ['CURRENT_TIMESTAMP', 'current_date', 'gen_random_uuid()', 'uuid_generate_v4()']) {
      expect(renderDefault('text', call)).toContain(`server_default=text("${call}")`);
    }
    expect(renderDefault('timestamptz', 'now()')).toContain('server_default=func.now()');
  });

  // Each of these reached PostgreSQL as DDL before: the first created a table, the second read the server's environment.
  it('fails the export on a default that is no literal and no known function', () => {
    for (const payload of [
      '0); CREATE TABLE pwned (id int); --',
      "pg_read_file('/proc/1/environ')",
      "'a'); DROP TABLE t; --'",
      "'a\\'",
      "'a'::text; DROP TABLE t",
      'now(); DROP TABLE t',
      '1 + 1',
      'hello',
    ]) {
      expect(() => renderDefault('text', payload)).toThrow(`t.value: the default ${JSON.stringify(payload)} is no SQL literal`);
    }
  });

  it('quotes an enum default as a literal, whatever it says', () => {
    const tables = withColumn({ id: 'c-state', name: 'state', type: 'text', enumId: 'e', default: "x'); DROP TABLE t; --" });
    const enums = { e: { name: 'State', kind: 'string' as const, members: [{ name: 'X', value: 'x' }] } };
    expect(renderModels('d', 'd', tables, enums)).toContain(`server_default="x'); DROP TABLE t; --"`);
  });

  it('names the enum type as Prisma does: the enum, a subset of it, and a name a model already holds', () => {
    const tables = {
      a: { createdAt: at, updatedAt: at, databaseId: 'd', name: 'state', columns: [{ id: 'c-id', name: 'id', type: 'integer', primaryKey: true }], foreignKeys: [] },
      b: {
        createdAt: at,
        updatedAt: at,
        databaseId: 'd',
        name: 'order_line',
        columns: [
          { id: 'c-id', name: 'id', type: 'integer', primaryKey: true },
          { id: 'c-status', name: 'status', type: 'text', enumId: 'e' },
          { id: 'c-short', name: 'short', type: 'text', enumId: 'e', enumValues: ['b', 'a'] },
        ],
        foreignKeys: [],
      },
    } as unknown as Record<string, Table>;
    const enums = { e: { name: 'state', kind: 'string' as const, members: [{ name: 'A', value: 'a' }, { name: 'B', value: 'b' }, { name: 'C', value: 'c' }] } };
    const prisma = renderSchema(['d'], tables, { d: { name: 'd' } }, enums);
    const models = renderModels('d', 'd', tables, enums);
    expect(prisma).toContain('enum StateEnum {');
    expect(models).toContain('mapped_column(Enum("a", "b", "c", name="StateEnum"))');
    expect(prisma).toContain('enum OrderLineShort {');
    expect(models).toContain('mapped_column(Enum("a", "b", name="OrderLineShort"))');
  });

  it('gives a sole integer key no auto-increment, as Prisma gives it no default', () => {
    const tables = {
      a: { createdAt: at, updatedAt: at, databaseId: 'd', name: 'counter', columns: [{ id: 'c-id', name: 'id', type: 'integer', primaryKey: true }], foreignKeys: [] },
      b: { createdAt: at, updatedAt: at, databaseId: 'd', name: 'ledger', columns: [{ id: 'c-id', name: 'id', type: 'bigint', primaryKey: true }, { id: 'c-seq', name: 'seq', type: 'integer' }], foreignKeys: [] },
    } as unknown as Record<string, Table>;
    const prisma = renderSchema(['d'], tables, { d: { name: 'd' } });
    const models = renderModels('d', 'd', tables);
    expect(prisma).toContain('  id Int @id\n');
    expect(prisma).toContain('  id BigInt @id\n');
    expect(models).toContain('    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)\n');
    expect(models).toContain('    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=False)\n');
    expect(models).toContain('    seq: Mapped[int] = mapped_column(Integer)\n');
    // A composite key never auto-increments in SQLAlchemy, so it needs no flag.
    expect(renderModels('db-orders', 'orders', TABLES, ENUMS)).toContain('    order_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)\n');
  });

  it('keeps a number enum as its scalar with the allowed values on one comment line', () => {
    const models = renderModels('db-edge', 'edge', EDGE_TABLES, EDGE_ENUMS);
    expect(models).toContain('    # allowed values: 1, 2 # injected\n    rank: Mapped[int | None] = mapped_column(Integer)\n');
  });

  it('notes a foreign key into another database instead of a constraint', () => {
    expect(renderModels('db-edge', 'edge', EDGE_TABLES, EDGE_ENUMS)).toContain(
      '    )\n    # logical reference to customer(id) in another database: not enforced\n\n    id: Mapped[int]',
    );
  });

  it('gives colliding class and attribute names their own spelling', () => {
    const models = renderModels('db-edge', 'edge', EDGE_TABLES, EDGE_ENUMS);
    expect(models).toContain('class Base_2(Base):\n    __tablename__ = "base"');
    expect(models).toContain('class OrderLine(Base):\n    __tablename__ = "order__line"');
    expect(models).toContain('class OrderLine_2(Base):\n    __tablename__ = "order_line"');
    expect(models).toContain('    metadata__2: Mapped[Any] = mapped_column("metadata", JSONB');
    expect(models).toContain('    metadata_: Mapped[str | None] = mapped_column(Text)');
    expect(models).toContain('    str_: Mapped[str | None] = mapped_column("str", Text)');
  });

  it('aliases an import a column name would shadow', () => {
    const models = renderModels('db-edge', 'edge', EDGE_TABLES, EDGE_ENUMS);
    expect(models).toContain('from datetime import date as date_2\nfrom datetime import datetime as datetime_2\n');
    expect(models).toContain('from sqlalchemy import func as func_2\nfrom sqlalchemy import text as text_2\n');
    expect(models).toContain('    datetime: Mapped[datetime_2] = mapped_column(DateTime(timezone=True), server_default=func_2.now())');
    expect(models).toContain('    uuid: Mapped[UUID] = mapped_column(Uuid)');
  });

  it('cuts a generated index name as Prisma does, keeping its suffix', () => {
    const table = 'a_really_long_table_name_that_goes_on_and_on';
    expect(buildIndexName(table, ['another_really_long_column_name', 'id'], '_key')).toBe('a_really_long_table_name_that_goes_on_and_on_another_really_key');
    expect(buildIndexName(table, ['another_really_long_column_name', 'id'], '_key')).toHaveLength(63);
    expect(buildIndexName('order_line', ['customer_id'], '_idx')).toBe('order_line_customer_id_idx');
    expect(renderModels('db-edge', 'edge', EDGE_TABLES, EDGE_ENUMS)).toContain('"a_really_long_table_name_that_goes_on_and_on_another_really_idx",');
  });

  it('writes a multi-line description and quotes the way ruff format keeps them', () => {
    const models = renderModels('db-edge', 'edge', EDGE_TABLES, EDGE_ENUMS);
    expect(models).toContain('class Shadow(Base):\n    """First line.\n    Second line\n      indented \\"quote\\"\n    """\n');
    expect(models).toContain(`comment='He said "hi" and \\'bye\\' "twice"'`);
  });
});

describe('the session module', () => {
  it('derives module and env key from one key and numbers a module name taken twice', () => {
    expect(planDatabaseKeys(['orders'])).toEqual([{ name: 'orders', module: 'orders', envKey: 'DATABASE_URL' }]);
    expect(planDatabaseKeys(['order-db', 'order--db', 'class'])).toEqual([
      { name: 'order-db', module: 'order_db', envKey: 'ORDER_DB_DATABASE_URL' },
      { name: 'order--db', module: 'order_db_2', envKey: 'ORDER__DB_DATABASE_URL' },
      { name: 'class', module: 'class_', envKey: 'CLASS_DATABASE_URL' },
    ]);
  });

  it('refuses two databases that would read the same env key', () => {
    expect(() => planDatabaseKeys(['order-db', 'order_db'])).toThrow('the databases order-db and order_db both read ORDER_DB_DATABASE_URL');
  });

  it('recommends the Annotated dependency and names the shutdown call', () => {
    const session = renderSession(planDatabaseKeys(['orders']));
    expect(session).toContain('`session: Annotated[AsyncSession, Depends(get_orders_session)]`');
    expect(session).toContain('Call `await dispose_engines()` when the app shuts down');
  });
});

// The generated modules, run by real SQLAlchemy: PostgreSQL DDL from the models, engines created and disposed.
describe('the generated modules, run by python3', () => {
  const root = mkdtempSync(join(tmpdir(), 'sqlalchemy-models-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'app/db'), { recursive: true });
  writeFileSync(join(root, 'app/__init__.py'), '');
  writeFileSync(join(root, 'app/db/__init__.py'), renderSession(planDatabaseKeys(['orders', 'order-db', 'order--db'])));
  writeFileSync(join(root, 'app/db/orders.py'), renderModels('db-orders', 'orders', TABLES, ENUMS));
  writeFileSync(join(root, 'app/db/edge.py'), renderModels('db-edge', 'edge', EDGE_TABLES, EDGE_ENUMS));
  const python = findPython(['sqlalchemy[asyncio]', 'asyncpg'], ['sqlalchemy', 'asyncpg', 'greenlet']);
  const run = (script: string[]) => {
    const result = Bun.spawnSync([...python, '-c', script.join('\n')], {
      cwd: root,
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', ORDERS_DATABASE_URL: 'postgresql://u:p@localhost:5432/orders' },
    });
    return { stderr: result.stderr.toString(), stdout: result.stdout.toString() };
  };
  const compile = (module: string) =>
    run([
      'from sqlalchemy.dialects import postgresql',
      'from sqlalchemy.schema import CreateIndex, CreateTable',
      `from app.db.${module} import Base`,
      'for table in Base.metadata.sorted_tables:',
      '    print(CreateTable(table).compile(dialect=postgresql.dialect()))',
      '    for index in sorted(table.indexes, key=lambda each: each.name):',
      '        print(CreateIndex(index).compile(dialect=postgresql.dialect()))',
    ]);

  it('compiles every table into CREATE TABLE for PostgreSQL', () => {
    const { stderr, stdout: ddl } = compile('orders');
    expect(stderr).toBe('');
    expect(ddl).toContain('CREATE TABLE customer');
    expect(ddl).toContain(`status "CustomerStatus" DEFAULT 'active' NOT NULL`);
    expect(ddl).toContain('PRIMARY KEY (order_id, position)');
    expect(ddl).toContain('FOREIGN KEY(customer_id) REFERENCES customer (id) ON DELETE CASCADE');
    expect(ddl).toContain('tags TEXT[] NOT NULL');
  }, 120_000);

  // Column names that shadowed `uuid.UUID`, `func.now()` or `text(...)` broke the class body before.
  it('compiles the edge tables: shadowing names, every default, names cut to 63 characters', () => {
    const { stderr, stdout: ddl } = compile('edge');
    expect(stderr).toBe('');
    expect(ddl).toContain('\tdatetime TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL');
    expect(ddl).toContain(`\ttext TEXT DEFAULT 'x' NOT NULL`);
    expect(ddl).toContain(`\tmetadata JSONB DEFAULT '{}'::jsonb NOT NULL`);
    expect(ddl).toContain(`\tquoted TEXT DEFAULT 'it''s' NOT NULL`);
    expect(ddl).toContain('\tstage "VeryLongStageEnum" NOT NULL');
    expect(ddl).toContain('CREATE UNIQUE INDEX a_really_long_table_name_that_goes_on_and_on_another_really_key ON');
    expect(ddl).toContain('CREATE TABLE order__line');
    expect(ddl).toContain('CREATE TABLE base (\n\tid INTEGER NOT NULL, \n\tPRIMARY KEY (id)\n)');
    expect(ddl).not.toContain('SERIAL');
  }, 120_000);

  it('reads the right env key per module, creates engines on use and disposes them', () => {
    const { stderr, stdout } = run([
      'import asyncio',
      'import app.db as db',
      'print(sorted(db.URL_KEYS.items()))',
      'print(db.get_sessionmaker("orders").kw["bind"].url.drivername)',
      'asyncio.run(db.dispose_engines())',
      'print(len(db._engines), db.get_sessionmaker.cache_info().currsize)',
    ]);
    expect(stderr).toBe('');
    expect(stdout).toBe(
      "[('order_db', 'ORDER_DB_DATABASE_URL'), ('order_db_2', 'ORDER__DB_DATABASE_URL'), ('orders', 'ORDERS_DATABASE_URL')]\npostgresql+asyncpg\n0 0\n",
    );
  }, 120_000);
});

describe('a float8 column', () => {
  it('is a SQLAlchemy Double mapped to float', () => {
    const table = { databaseId: 'db1', name: 'reading', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'c-ratio', name: 'ratio', type: 'float8', nullable: true }], foreignKeys: [] };
    const models = renderModels('db1', 'shop', { t1: table as Table });
    expect(models).toContain('    ratio: Mapped[float | None] = mapped_column(Double)');
    expect(models).toContain('from sqlalchemy import Double, Uuid');
  });
});
