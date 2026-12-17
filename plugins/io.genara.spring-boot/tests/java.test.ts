import { describe, expect, it } from 'bun:test';
import { buildKebabName, buildMemberName, buildPackageSegment, buildTypeName, formatCommentText, formatStringLiteral } from '../src/java';

describe('Java names', () => {
  it('turns any spec name into a legal identifier', () => {
    expect(buildTypeName('invoice line')).toBe('InvoiceLine');
    expect(buildMemberName('customer_id')).toBe('customerId');
    expect(buildMemberName('2fa', 'handle')).toBe('handle2fa');
    expect(buildMemberName('import')).toBe('import_');
    expect(buildMemberName('class')).toBe('class_');
    expect(buildTypeName('')).toBe('Type');
    expect(buildPackageSegment('billing-api')).toBe('billingapi');
    expect(buildKebabName('Billing API')).toBe('billing-api');
  });
});

describe('Java text', () => {
  it('doubles every backslash, so no \\u escape survives for javac to decode', () => {
    expect(formatStringLiteral('a\\u0022b')).toBe('"a\\\\u0022b"');
    expect(formatCommentText('\\u002a\\u002f code')).toBe('\\\\u002a\\\\u002f code');
  });

  it('keeps a comment closed and on one line', () => {
    expect(formatCommentText('end */ code();\nnext')).toBe('end *\\/ code(); next');
  });

  it('escapes quotes and line breaks inside a string', () => {
    expect(formatStringLiteral('say "hi"\nthen')).toBe('"say \\"hi\\"\\nthen"');
  });
});
