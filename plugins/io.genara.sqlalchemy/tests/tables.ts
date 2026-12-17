import type { Table } from '@genara-io/model';
import type { Enums } from '../src/models';

const at = '2026-01-01T00:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };

/** Two tables of `orders` with every column type, a composite key, a foreign key, indexes and an enum. */
export const TABLES = {
  't-customer': {
    ...stamps,
    databaseId: 'db-orders',
    name: 'customer',
    description: 'Who buys.',
    columns: [
      { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true },
      { id: 'c-email', name: 'email', type: 'text' },
      { id: 'c-class', name: 'class', type: 'text', nullable: true },
      { id: 'c-status', name: 'status', type: 'text', enumId: 'en-status', default: 'active' } as Table['columns'][number],
      { id: 'c-created_at', name: 'created_at', type: 'timestamptz', default: 'now()' },
    ],
    foreignKeys: [],
    indexes: [{ unique: true, columns: [{ columnId: 'c-email' }] }],
  },
  't-line': {
    ...stamps,
    databaseId: 'db-orders',
    name: 'order_line',
    columns: [
      { id: 'c-order_id', name: 'order_id', type: 'bigint', primaryKey: true },
      { id: 'c-position', name: 'position', type: 'integer', primaryKey: true },
      { id: 'c-customer_id', name: 'customer_id', type: 'uuid' },
      { id: 'c-price', name: 'price', type: 'decimal', default: '0' },
      { id: 'c-paid', name: 'paid', type: 'boolean', default: 'false' },
      { id: 'c-due', name: 'due', type: 'date', nullable: true },
      { id: 'c-meta', name: 'meta', type: 'jsonb', nullable: true },
      { id: 'c-scan', name: 'scan', type: 'bytea', nullable: true },
      { id: 'c-tags', name: 'tags', type: 'text', listType: 'genara/postgresql/array' },
    ],
    foreignKeys: [{ columnIds: ['c-customer_id'], targetTableId: 't-customer', targetColumnIds: ['c-id'], onDelete: 'Cascade' }],
    indexes: [{ name: 'order_line_due', unique: false, columns: [{ columnId: 'c-due', direction: 'desc' }] }],
  },
} as unknown as Record<string, Table>;

export const ENUMS: Enums = {
  'en-status': { ...stamps, name: 'CustomerStatus', kind: 'string' as const, members: [{ name: 'Active', value: 'active' }, { name: 'Gone', value: 'gone' }] },
};

const LONG_TABLE = 'a_really_long_table_name_that_goes_on_and_on';

/**
 * `edge`: names that collide with the base class, each other, imports and builtins, every allowed default,
 * names past PostgreSQL's 63 characters, a long enum, a multi-line description and quotes in a comment.
 */
export const EDGE_TABLES = {
  't-base': { ...stamps, databaseId: 'db-edge', name: 'base', columns: [{ id: 'c-id', name: 'id', type: 'integer', primaryKey: true }], foreignKeys: [] },
  't-double': { ...stamps, databaseId: 'db-edge', name: 'order__line', columns: [{ id: 'c-id', name: 'id', type: 'integer', primaryKey: true }], foreignKeys: [] },
  't-single': { ...stamps, databaseId: 'db-edge', name: 'order_line', columns: [{ id: 'c-id', name: 'id', type: 'integer', primaryKey: true }], foreignKeys: [] },
  't-shadow': {
    ...stamps,
    databaseId: 'db-edge',
    name: 'shadow',
    description: 'First line.\nSecond line\n  indented "quote"',
    columns: [
      { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true },
      { id: 'c-uuid', name: 'uuid', type: 'uuid' },
      { id: 'c-datetime', name: 'datetime', type: 'timestamptz', default: 'now()' },
      { id: 'c-decimal', name: 'decimal', type: 'decimal', default: '-1.5' },
      { id: 'c-text', name: 'text', type: 'text', default: "'x'" },
      { id: 'c-func', name: 'func', type: 'timestamptz', default: 'now()' },
      { id: 'c-date', name: 'date', type: 'date', default: 'CURRENT_DATE' },
      { id: 'c-metadata', name: 'metadata', type: 'jsonb', default: "'{}'::jsonb" },
      { id: 'c-metadata_', name: 'metadata_', type: 'text', nullable: true },
      { id: 'c-str', name: 'str', type: 'text', nullable: true },
      { id: 'c-later', name: 'later', type: 'uuid', default: 'gen_random_uuid()' },
      { id: 'c-stamped', name: 'stamped', type: 'timestamptz', default: 'CURRENT_TIMESTAMP' },
      { id: 'c-flag', name: 'flag', type: 'boolean', default: 'TRUE' },
      { id: 'c-nothing', name: 'nothing', type: 'text', nullable: true, default: 'NULL' },
      { id: 'c-v4', name: 'v4', type: 'uuid', default: 'uuid_generate_v4()' },
      { id: 'c-quoted', name: 'quoted', type: 'text', default: "'it''s'", description: 'He said "hi" and \'bye\' "twice"' },
      { id: 'c-stage', name: 'stage', type: 'text', enumId: 'en-stage' },
      { id: 'c-rank', name: 'rank', type: 'integer', enumId: 'en-rank', nullable: true },
    ],
    foreignKeys: [],
  },
  't-long': {
    ...stamps,
    databaseId: 'db-edge',
    name: LONG_TABLE,
    columns: [
      { id: 'c-id', name: 'id', type: 'integer', primaryKey: true },
      { id: 'c-another_really_long_column_name', name: 'another_really_long_column_name', type: 'integer' },
      { id: 'c-shadow_id', name: 'shadow_id', type: 'uuid' },
      { id: 'c-remote_id', name: 'remote_id', type: 'uuid', nullable: true },
    ],
    foreignKeys: [
      { columnIds: ['c-shadow_id'], targetTableId: 't-shadow', targetColumnIds: ['c-id'], onDelete: 'SetNull' },
      { columnIds: ['c-remote_id'], targetTableId: 't-customer', targetColumnIds: ['c-id'] },
    ],
    indexes: [
      { unique: true, columns: [{ columnId: 'c-another_really_long_column_name' }, { columnId: 'c-id' }] },
      { unique: false, columns: [{ columnId: 'c-another_really_long_column_name' }, { columnId: 'c-shadow_id' }] },
    ],
  },
  ...TABLES,
} as unknown as Record<string, Table>;

export const EDGE_ENUMS: Enums = {
  ...ENUMS,
  'en-stage': {
    ...stamps,
    name: 'Very Long Stage Enum',
    kind: 'string',
    members: Array.from({ length: 14 }, (_, index) => ({ name: `Member ${index}`, value: `member_value_${index}` })),
  },
  'en-rank': { ...stamps, name: 'Rank', kind: 'number', members: [{ name: 'Low', value: 1 }, { name: 'High', value: '2\r\n# injected' }] },
};
