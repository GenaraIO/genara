import { describe, expect, it } from 'bun:test';
import { renderProjectEnum, type EnumDefinition } from '../src/declaration/index.js';

const status: EnumDefinition = {
  name: 'order status',
  description: 'Where an order is.\nUpdated by the shop.',
  kind: 'string',
  members: [
    { name: 'Pending', value: 'PENDING' },
    { name: 'In transit', value: 'IN_TRANSIT', description: 'Left the */ warehouse' },
    { name: 'in-transit', value: "it's" },
    { name: '2fa', value: 'TWO' },
  ],
};

const level: EnumDefinition = { name: 'class', kind: 'number', members: [{ name: 'Low', value: 1 }, { name: 'High', value: 10, description: null }] };

describe('renderProjectEnum', () => {
  it('writes a TypeScript enum keyed by the label and storing the value', () => {
    expect(renderProjectEnum(status)).toBe(
      [
        '/** Where an order is. Updated by the shop. */',
        'export enum OrderStatus {',
        '  Pending = \'PENDING\',',
        '  /** Left the *\\/ warehouse */',
        '  InTransit = \'IN_TRANSIT\',',
        "  InTransit2 = 'it\\'s',",
        '  Value2fa = \'TWO\',',
        '}',
      ].join('\n'),
    );
    expect(renderProjectEnum(level, 'typescript')).toBe(['export enum Class {', '  Low = 1,', '  High = 10,', '}'].join('\n'));
  });

  it('writes a Python Enum, an IntEnum for numbers', () => {
    expect(renderProjectEnum(status, 'python')).toBe(
      [
        'from enum import Enum',
        '',
        '',
        'class OrderStatus(str, Enum):',
        '    """Where an order is. Updated by the shop."""',
        '',
        '    PENDING = "PENDING"',
        '    # Left the */ warehouse',
        '    IN_TRANSIT = "IN_TRANSIT"',
        '    IN_TRANSIT_2 = "it\'s"',
        '    VALUE_2FA = "TWO"',
      ].join('\n'),
    );
    expect(renderProjectEnum(level, 'python')).toBe(['from enum import IntEnum', '', '', 'class Class(IntEnum):', '    LOW = 1', '    HIGH = 10'].join('\n'));
    expect(renderProjectEnum({ name: 'Empty', kind: 'string', members: [], description: '  ' }, 'python')).toContain('    pass');
  });

  it('renders nothing for a language the SDK does not know', () => {
    expect(renderProjectEnum(status, 'cobol')).toBeUndefined();
  });
});
