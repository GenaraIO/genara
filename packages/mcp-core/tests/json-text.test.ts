import { describe, expect, test } from 'bun:test';
import * as z from 'zod/v4';
import { acceptJsonText, parseJsonText } from '../src/json-text';

describe('parseJsonText', () => {
  test('text holding a JSON list or object becomes the value; other values stay', () => {
    expect(parseJsonText(' [1, 2] ')).toEqual([1, 2]);
    expect(parseJsonText('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonText('[broken')).toBe('[broken');
    expect(parseJsonText('plain')).toBe('plain');
    expect(parseJsonText(3)).toBe(3);
  });
});

describe('acceptJsonText', () => {
  const shape = acceptJsonText({
    list: z.array(z.string()).optional().describe('a list'),
    map: z.record(z.string(), z.number()).nullable().optional(),
    thing: z.object({ a: z.string() }).default({ a: 'x' }),
    name: z.string(),
  });
  const schema = z.object(shape);

  test('lists, records and objects take JSON text, also behind optional, nullable and default; text fields stay text', () => {
    expect(schema.parse({ list: '["a"]', map: '{"k":1}', thing: '{"a":"b"}', name: '["n"]' })).toEqual({ list: ['a'], map: { k: 1 }, thing: { a: 'b' }, name: '["n"]' });
    expect(schema.parse({ name: 'n' })).toEqual({ name: 'n', thing: { a: 'x' } });
  });

  test('the listed JSON schema stays as without it', () => {
    const plain = z.object({ list: z.array(z.string()).optional().describe('a list'), map: z.record(z.string(), z.number()).nullable().optional(), thing: z.object({ a: z.string() }).default({ a: 'x' }), name: z.string() });
    expect(z.toJSONSchema(schema, { io: 'input' })).toEqual(z.toJSONSchema(plain, { io: 'input' }));
  });
});
