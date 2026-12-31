import { describe, expect, it } from 'bun:test';
import type { Column } from '@genara-io/model';
import { buildLiteralDefault } from '../src/default-literal';

const column = (values: Partial<Column>): Column => ({ id: 'c', name: 'value', type: 'text', ...values });

describe('buildLiteralDefault', () => {
  it.each([
    [{ default: "'active'" }, '"active"'],
    [{ default: "''" }, '""'],
    [{ default: "'it''s \"new\"'" }, '"it\'s \\"new\\""'],
    [{ type: 'jsonb', default: '\'{"a":[]}\'' }, '"{\\"a\\":[]}"'],
    [{ listType: 'x/array', default: "'{}'" }, '[]'],
  ] as [Partial<Column>, string][])('writes %o in the words of Prisma', (values, expected) => {
    expect(buildLiteralDefault(column(values))).toBe(` @default(${expected})`);
  });

  it.each([
    {},
    { default: 'gen_random_uuid()' },
    { default: "'a'::text" },
    { default: "'a' || 'b'" },
    { type: 'jsonb', default: "'no json'" },
    { type: 'date', default: "'2026-12-31'" },
    { listType: 'x/array', default: "'{a}'" },
  ] as Partial<Column>[])('leaves %o to the database', (values) => {
    expect(buildLiteralDefault(column(values))).toBeUndefined();
  });
});
