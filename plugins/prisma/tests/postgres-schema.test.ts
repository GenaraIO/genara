import { describe, expect, it } from 'bun:test';
import type { Table } from '@genara-io/model';
import { buildModelName, renderSchema } from '../src/postgres/schema';
import { readEnums } from '../src/postgres/enums';

const databases = { 'db-order': { name: 'orderdb' }, 'db-user': { name: 'userdb' } };

const users: Table = {
  databaseId: 'db-user',
  name: 'users',
  columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }],
  foreignKeys: [],
};
const orders: Table = {
  databaseId: 'db-order',
  name: 'orders',
  columns: [
    { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true },
    { id: 'c-user_id', name: 'user_id', type: 'uuid' },
    { id: 'c-status', name: 'status', type: 'text', default: "'open'" },
    { id: 'c-created_at', name: 'created_at', type: 'timestamptz', default: 'now()' },
    { id: 'c-paid', name: 'paid', type: 'boolean', default: 'false' },
  ],
  foreignKeys: [{ columnIds: ['c-user_id'], targetTableId: 't-users', targetColumnIds: ['c-id'] }],
};
const orderItem: Table = {
  databaseId: 'db-order',
  name: 'order_item',
  columns: [
    { id: 'c-order_id', name: 'order_id', type: 'uuid', primaryKey: true },
    { id: 'c-line', name: 'line', type: 'integer', primaryKey: true },
    { id: 'c-quantity', name: 'quantity', type: 'integer', default: '1' },
    { id: 'c-note', name: 'note', type: 'text', nullable: true },
    { id: 'c-tags', name: 'tags', type: 'text', listType: 'genara/postgresql/array', nullable: true },
    { id: 'c-_raw', name: '_raw', type: 'jsonb', nullable: true },
  ],
  foreignKeys: [{ columnIds: ['c-order_id'], targetTableId: 't-orders', targetColumnIds: ['c-id'], onDelete: 'Cascade' }],
};
const tables = { 't-users': users, 't-orders': orders, 't-item': orderItem };

const model = (schema: string, name: string) => schema.slice(schema.indexOf(`model ${name} {`), schema.indexOf('}\n', schema.indexOf(`model ${name} {`)) + 1);

describe('renderSchema', () => {
  it('keeps table and column names with upper-case letters', () => {
    const cased: Table = { ...users, name: 'UserProfile', columns: [{ id: 'c-id', name: 'UserId', type: 'uuid', primaryKey: true }, { id: 'c-at', name: 'createdAt', type: 'timestamptz' }] };
    const profile = model(renderSchema(['db-user'], { 't-users': cased }, databases), 'UserProfile');
    expect(profile).toContain('  UserId String @id @default(uuid()) @db.Uuid\n');
    expect(profile).toContain('  createdAt DateTime @db.Timestamptz\n');
    expect(profile).toContain('  @@map("UserProfile")\n');
  });

  it('lets the client set the time of the last change, and no other time', () => {
    const at = (name: string, more: object = {}) => ({ id: `c-${name}`, name, type: 'timestamptz' as const, ...more });
    const timed: Table = { ...users, columns: [...users.columns, at('updated_at', { default: 'now()' }), at('updatedAt'), at('updated_at_source'), { id: 'c-day', name: 'updated_At', type: 'date' }] };
    const block = model(renderSchema(['db-user'], { 't-users': timed }, databases), 'Users');
    expect(block).toContain('  updated_at DateTime @default(now()) @updatedAt @db.Timestamptz\n');
    expect(block).toContain('  updatedAt DateTime @updatedAt @db.Timestamptz\n');
    expect(block.match(/@updatedAt/g)).toHaveLength(2);
  });

  it('refuses two tables that become one model', () => {
    const twice = { a: { ...users, name: 'user_profile' }, b: { ...users, name: 'UserProfile' } };
    expect(() => renderSchema(['db-user'], twice, databases)).toThrow('both become the Prisma model UserProfile; rename one of them in Genara');
  });

  it('writes only the generator and the datasource without a database', () => {
    const schema = renderSchema([], tables, databases);
    expect(schema).not.toContain('model ');
    expect(schema).toStartWith('generator client {');
    expect(schema).toEndWith('}\n');
  });

  it('renders only the tables of the database, sorted by name, with @@map', () => {
    const schema = renderSchema(['db-order'], tables, databases);
    expect(schema.indexOf('model OrderItem {')).toBeLessThan(schema.indexOf('model Orders {'));
    expect(schema).not.toContain('model Users {');
    expect(model(schema, 'OrderItem')).toContain('  @@map("order_item")\n');
  });

  it('maps column types, defaults, lists, nullable and a column that needs @map', () => {
    const item = model(renderSchema(['db-order'], tables, databases), 'OrderItem');
    expect(item).toContain('  order_id String @db.Uuid\n');
    expect(item).toContain('  quantity Int @default(1)\n');
    expect(item).toContain('  note String?\n');
    expect(item).toContain('  tags String[]\n');
    expect(item).toContain('  c_raw Json? @map("_raw")\n');

    const order = model(renderSchema(['db-order'], tables, databases), 'Orders');
    expect(order).toContain('  id String @id @default(uuid()) @db.Uuid\n');
    expect(order).toContain(`  status String @default("open")\n`);
    expect(order).toContain('  created_at DateTime @default(now()) @db.Timestamptz\n');
    expect(order).toContain('  paid Boolean @default(false)\n');
  });

  it('writes a composite key as @@id and a real foreign key with its back relation', () => {
    const schema = renderSchema(['db-order'], tables, databases);
    const item = model(schema, 'OrderItem');
    expect(item).toContain('  @@id([order_id, line])\n');
    expect(item).toContain(
      '  orders Orders @relation("order_item_order_id_fkey", fields: [order_id], references: [id], onDelete: Cascade)\n',
    );
    expect(item).not.toContain('@@index([order_id])');
    expect(model(schema, 'Orders')).toContain('  order_item OrderItem[] @relation("order_item_order_id_fkey")\n');
  });

  it('keeps a reference into another database as a plain indexed column', () => {
    const order = model(renderSchema(['db-order'], tables, databases), 'Orders');
    expect(order).toContain('  user_id String @db.Uuid\n');
    expect(order).toContain('  // logical reference to userdb.users(id): not enforced by the database\n');
    expect(order).toContain('  @@index([user_id])\n');
    expect(order).not.toContain('Users');
  });

  it('renders unique constraints and ordered indexes, and skips a foreign-key index an explicit one covers', () => {
    const indexed: Table = {
      ...orders,
      indexes: [
        { name: 'orders_status_key', unique: true, columns: [{ columnId: 'c-status' }] },
        { unique: false, columns: [{ columnId: 'c-user_id' }, { columnId: 'c-created_at', direction: 'desc' }] },
      ],
    };
    const order = model(renderSchema(['db-order'], { ...tables, 't-orders': indexed }, databases), 'Orders');
    expect(order).toContain('  @@unique([status], map: "orders_status_key")\n');
    expect(order).toContain('  @@index([user_id, created_at(sort: Desc)])\n');
    expect(order.match(/@@index\(\[user_id/g)).toHaveLength(1);
  });

  it('keeps the foreign-key index when an explicit index starts with other columns', () => {
    const indexed: Table = { ...orders, indexes: [{ unique: false, columns: [{ columnId: 'c-status' }, { columnId: 'c-user_id' }] }] };
    const order = model(renderSchema(['db-order'], { ...tables, 't-orders': indexed }, databases), 'Orders');
    expect(order).toContain('  @@index([user_id])\n');
    expect(order).toContain('  @@index([status, user_id])\n');
  });

  it('names both sides of a self relation apart and makes a key-to-key link one-to-one', () => {
    const node: Table = {
      databaseId: 'db-order',
      name: 'node',
      columns: [
        { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true },
        { id: 'c-parent_id', name: 'parent_id', type: 'uuid', nullable: true },
      ],
      foreignKeys: [{ columnIds: ['c-parent_id'], targetTableId: 't-node', targetColumnIds: ['c-id'], onDelete: 'SetNull' }],
    };
    const detail: Table = {
      databaseId: 'db-order',
      name: 'order_detail',
      columns: [{ id: 'c-order_id', name: 'order_id', type: 'uuid', primaryKey: true }],
      foreignKeys: [{ columnIds: ['c-order_id'], targetTableId: 't-orders', targetColumnIds: ['c-id'] }],
    };
    const schema = renderSchema(['db-order'], { 't-node': node, 't-orders': orders, 't-detail': detail }, databases);
    const self = model(schema, 'Node');
    expect(self).toContain('  node Node? @relation("node_parent_id_fkey", fields: [parent_id], references: [id], onDelete: SetNull)\n');
    expect(self).toContain('  node_by_parent_id Node[] @relation("node_parent_id_fkey")\n');
    expect(model(schema, 'Orders')).toContain('  order_detail OrderDetail? @relation("order_detail_order_id_fkey")\n');
  });

  it('turns snake_case into a PascalCase model name', () => {
    expect(buildModelName('order_item')).toBe('OrderItem');
    expect(buildModelName('__')).toBe('Table');
  });
});

describe('renderSchema with enums', () => {
  const kind = {
    name: 'Activity kind',
    kind: 'string' as const,
    members: [
      { name: 'Login', value: 'login' },
      { name: 'Pat created', value: 'pat_created' },
      { name: '2fa', value: 'mfa' },
    ],
  };
  const level = { name: 'Level', kind: 'number' as const, members: [{ name: 'Low', value: 1 }, { name: 'High', value: 2 }] };
  const enums = { 'e-kind': kind, 'e-level': level };
  const activity = (columns: object[]): Table =>
    ({
      databaseId: 'db-order',
      name: 'activity',
      columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, ...columns],
      foreignKeys: [],
    }) as Table;
  const render = (columns: object[], extra: Record<string, Table> = {}) =>
    renderSchema(['db-order'], { 't-activity': activity(columns), ...extra }, databases, enums);

  it('writes a string enum as a Prisma enum with @map for members that are not named like their value', () => {
    const schema = render([{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind' }]);
    expect(schema).toContain(
      'enum ActivityKind {\n  Login @map("login")\n  PatCreated @map("pat_created")\n  V2fa @map("mfa")\n}\n',
    );
    expect(model(schema, 'Activity')).toContain('  kind ActivityKind\n');
  });

  it('keeps the name of a member that is named like its value, and names no two members alike', () => {
    const members = ['active', 'pat_created', 'default'].map((value) => ({ name: value, value }));
    const same = { name: 'State', kind: 'string' as const, members: [...members, { name: 'Pat_created', value: 'other' }, { name: '2fa', value: 'mfa' }, { name: 'a-b', value: 'a_b' }] };
    const schema = renderSchema(['db-order'], { 't-activity': activity([{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-state', default: "'active'" }]) }, databases, { 'e-state': same });
    expect(schema).toContain('enum State {\n  active\n  pat_created\n  default\n  PatCreated @map("other")\n  V2fa @map("mfa")\n  AB @map("a_b")\n}\n');
    expect(model(schema, 'Activity')).toContain('  kind State @default(active)\n');
  });

  it('shares one enum between columns and keeps nullable, list and default on the enum type', () => {
    const schema = render([
      { id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind', default: "'login'" },
      { id: 'c-previous', name: 'previous', type: 'text', enumId: 'e-kind', nullable: true },
      { id: 'c-history', name: 'history', type: 'text', enumId: 'e-kind', listType: 'genara/monolith-postgres/array' },
      { id: 'c-odd', name: 'odd', type: 'text', enumId: 'e-kind', default: 'gen()' },
    ]);
    expect(schema.match(/enum ActivityKind \{/g)).toHaveLength(1);
    const body = model(schema, 'Activity');
    expect(body).toContain('  kind ActivityKind @default(Login)\n');
    expect(body).toContain('  previous ActivityKind?\n');
    expect(body).toContain('  history ActivityKind[]\n');
    expect(body).toContain('  odd ActivityKind @default(dbgenerated("gen()"))\n');
  });

  it('gives a column with a subset its own enum named after table and column', () => {
    const schema = render([
      { id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind' },
      { id: 'c-main', name: 'main', type: 'text', enumId: 'e-kind', enumValues: ['login'] },
      { id: 'c-again', name: 'again', type: 'text', enumId: 'e-kind', enumValues: ['login'] },
    ]);
    expect(schema).toContain('enum ActivityMain {\n  Login @map("login")\n}\n');
    expect(model(schema, 'Activity')).toContain('  again ActivityMain\n');
    expect(schema).not.toContain('enum ActivityAgain');
  });

  it('keeps a number enum as Int and notes the allowed values', () => {
    const body = model(render([{ id: 'c-level', name: 'level', type: 'integer', enumId: 'e-level', enumValues: [2] }]), 'Activity');
    expect(body).toContain('  level Int // allowed values: 2\n');
  });

  const dotted = { name: 'Order event', kind: 'string' as const, members: [{ name: 'Paid', value: 'order.paid' }, { name: 'Two lines', value: 'a\nb' }, { name: 'Open', value: 'open' }] };

  it('keeps an enum with a value Prisma cannot name as String, so the code speaks the stored value', () => {
    const columns = [
      { id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-dot', default: "'order.paid'" },
      { id: 'c-bare', name: 'bare', type: 'text', enumId: 'e-dot', default: 'order.paid', nullable: true },
      { id: 'c-main', name: 'main', type: 'text', enumId: 'e-dot', enumValues: ['open'] },
    ];
    const schema = renderSchema(['db-order'], { 't-activity': activity(columns) }, databases, { 'e-dot': dotted });
    expect(schema).not.toContain('enum OrderEvent');
    expect(model(schema, 'Activity')).toContain('  kind String @default("order.paid") // allowed values: order.paid, a b, open\n');
    expect(model(schema, 'Activity')).toContain('  bare String? @default("order.paid") // allowed values: order.paid, a b, open\n');
    expect(model(schema, 'Activity')).toContain('  main ActivityMain\n');
  });

  it('keeps every enum a type of the database while an older plugin writes the SQL', () => {
    const plugins = { get: (id: string) => ({ artifactId: `ns/${id.split('/')[1]}` }) };
    const read = (id: string, version: string) => readEnums(plugins, { enums: { 'e-dot': dotted }, plugins: [{ id, version }] })['e-dot']!.keepsType === true;
    expect(read('genara/postgresql', '2.23.0')).toBe(true);
    expect(read('ns/postgresql', '2.23.0')).toBe(true);
    expect(read('genara/sqlalchemy', '0.16.0')).toBe(true);
    expect(read('genara/postgresql', '2.24.0')).toBe(false);
    expect(read('genara/nestjs', '0.1.0')).toBe(false);
    const kept = readEnums(plugins, { enums: { 'e-dot': dotted }, plugins: [{ id: 'genara/postgresql', version: '2.23.0' }] });
    const columns = [{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-dot' }];
    expect(renderSchema(['db-order'], { 't-activity': activity(columns) }, databases, kept)).toContain('enum OrderEvent {\n  Paid @map("order.paid")\n');
  });

  it('avoids a model name and a duplicate member name, and ignores an unknown enum', () => {
    const clash = { ...kind, name: 'activity', members: [{ name: 'A b', value: 'x' }, { name: 'A-b', value: 'y' }] };
    const schema = renderSchema(['db-order'], { 't-activity': activity([{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind' }, { id: 'c-ghost', name: 'ghost', type: 'text', enumId: 'e-missing' }]) }, databases, { 'e-kind': clash });
    expect(schema).toContain('enum ActivityEnum {\n  AB @map("x")\n  AB_2 @map("y")\n}\n');
    expect(model(schema, 'Activity')).toContain('  ghost String\n');
  });

  it('numbers a clash that repeats and leaves a schema without enums unchanged', () => {
    const second = activity([{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind' }]);
    const first = { ...second, name: 'activity_kind' } as Table;
    const schema = renderSchema(['db-order'], { 't-a': first, 't-b': second }, databases, { 'e-kind': kind });
    expect(schema).toContain('enum ActivityKindEnum {');
    expect(renderSchema(['db-order'], tables, databases, enums)).toBe(renderSchema(['db-order'], tables, databases));
  });

  it('prefixes a name that starts with a digit or has no letters', () => {
    const odd = { name: '!!', kind: 'string' as const, members: [{ name: '!', value: 'z' }] };
    const schema = renderSchema(['db-order'], { 't-activity': activity([{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-odd' }]) }, databases, { 'e-odd': odd });
    expect(schema).toContain('enum Enum {\n  V @map("z")\n}\n');
  });
});

describe('a float8 column', () => {
  it('is a Prisma Float, which is double precision on PostgreSQL', () => {
    const table = { databaseId: 'db1', name: 'reading', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'c-ratio', name: 'ratio', type: 'float8', nullable: true }], foreignKeys: [] };
    expect(renderSchema(['db1'], { t1: table as Table }, { db1: { name: 'shop' } })).toMatch(/ratio\s+Float\?/);
  });
});

describe('a described table and column', () => {
  const described = {
    databaseId: 'db1',
    name: 'reading',
    description: 'Sensor values.\n\nOne row per second.',
    columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true, description: 'Row key' }, { id: 'c-ratio', name: 'ratio', type: 'float8', nullable: true }],
    foreignKeys: [],
  } as Table;

  it('is written as /// lines before the model and the field, and an undescribed field gets none', () => {
    const schema = renderSchema(['db1'], { t1: described }, {});
    expect(schema).toContain('/// Sensor values.\n///\n/// One row per second.\nmodel Reading {');
    expect(schema).toContain('  /// Row key\n  id String @id');
    expect(schema).not.toContain('/// \n');
    expect(schema).toMatch(/\n {2}ratio Float\?/);
    expect(schema).not.toMatch(/\/\/\/[^\n]*\n {2}ratio/);
  });
});

describe('renderSchema over a group of databases', () => {
  it('makes a foreign key between two databases of one group a real relation', () => {
    const owner = { name: 'orders', databaseId: 'db-a', columns: [{ id: 'c1', name: 'id', type: 'uuid' }, { id: 'c2', name: 'customer_id', type: 'uuid' }], primaryKey: ['c1'], foreignKeys: [{ columnIds: ['c2'], targetTableId: 't-customer', targetColumnIds: ['k1'] }] } as unknown as Table;
    const target = { name: 'customer', databaseId: 'db-b', columns: [{ id: 'k1', name: 'id', type: 'uuid' }], primaryKey: ['k1'], foreignKeys: [] } as unknown as Table;
    const tables = { 't-orders': owner, 't-customer': target };
    const grouped = renderSchema(['db-a', 'db-b'], tables, {});
    expect(grouped).toContain('model Customer {');
    expect(grouped).toContain('@relation("orders_customer_id_fkey"');
    expect(renderSchema(['db-a'], tables, {})).toContain('logical reference to another database.customer(id)');
  });
});
