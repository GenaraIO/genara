import { describe, expect, it } from 'bun:test';
import { SCHEMA_VALIDATION_PIPE } from '../src/schema-validation-pipe';

/** The class of the rendered pipe, without its decorator and with an exception that keeps its body. */
function loadPipe(): new (schema: unknown) => { transform(value: unknown, metadata: { type: string }): Promise<unknown> } {
  const source = SCHEMA_VALIDATION_PIPE.replace(/^import \{[^}]*\} from '@nestjs\/common';/, '').replace('@Injectable()\nexport class', 'return class');
  const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(`function load(BadRequestException: unknown) {${source}}`);
  return new Function(`${js}; return load(class extends Error { constructor(body) { super(JSON.stringify(body)); } });`)();
}

const BODY = { type: 'body' };
const schema = (answer: unknown) => ({ '~standard': { validate: () => answer } });

describe('SCHEMA_VALIDATION_PIPE', () => {
  it('imports no schema library', () => {
    // The plugin model forbids that this plugin depends on another one for it.
    expect(SCHEMA_VALIDATION_PIPE).not.toMatch(/from '(zod|valibot)'/);
    expect(SCHEMA_VALIDATION_PIPE).toContain('export class SchemaValidationPipe');
  });

  it('returns the parsed value, from a synchronous or an asynchronous schema', async () => {
    const Pipe = loadPipe();
    expect(await new Pipe(schema({ value: { a: 1 } })).transform({}, BODY)).toEqual({ a: 1 });
    expect(await new Pipe(schema(Promise.resolve({ value: 2 }))).transform({}, BODY)).toBe(2);
  });

  it('refuses the fields a schema leaves out of a body or a query, at any depth, and not those of a path', async () => {
    const Pipe = loadPipe();
    const pipe = new Pipe(schema({ value: { at: new Date(0), free: { any: 1 }, lines: [{ id: 1 }, { id: 2 }] } }));
    const known = { at: '1970-01-01T00:00:00Z', free: { any: 1 }, lines: [{ id: 1 }, { id: 2 }] };
    expect(await pipe.transform(known, BODY)).toMatchObject({ free: { any: 1 } });
    const more = { ...known, constructor: 1, lines: [{ id: 1 }, { id: 2, other: 'x' }] };
    for (const type of ['body', 'query']) {
      await expect(pipe.transform(more, { type })).rejects.toThrow('[{"field":"lines.1.other","message":"should not exist"},{"field":"constructor","message":"should not exist"}]');
    }
    expect(await pipe.transform(more, { type: 'param' })).toMatchObject({ free: { any: 1 } });
  });

  it('names the field of each issue, with the path of zod (keys) and of valibot (objects with a key)', async () => {
    const Pipe = loadPipe();
    const refusal = (path: unknown) => new Pipe(schema({ issues: [{ message: 'no', path }] })).transform({}, BODY);
    await expect(refusal(['tags', 0])).rejects.toThrow('[{"field":"tags.0","message":"no"}]');
    await expect(refusal([{ key: 'tags' }, { key: 0 }])).rejects.toThrow('[{"field":"tags.0","message":"no"}]');
    await expect(refusal(undefined)).rejects.toThrow('[{"field":"","message":"no"}]');
  });
});
