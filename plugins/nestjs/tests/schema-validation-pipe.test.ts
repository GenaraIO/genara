import { describe, expect, it } from 'bun:test';
import { SCHEMA_VALIDATION_PIPE } from '../src/schema-validation-pipe';

/** The class of the rendered pipe, without its decorator and with an exception that keeps its body. */
function loadPipe(): new (schema: unknown) => { transform(value: unknown): Promise<unknown> } {
  const source = SCHEMA_VALIDATION_PIPE.replace(/^import \{[^}]*\} from '@nestjs\/common';/, '').replace('@Injectable()\nexport class', 'return class');
  const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(`function load(BadRequestException: unknown) {${source}}`);
  return new Function(`${js}; return load(class extends Error { constructor(body) { super(JSON.stringify(body)); } });`)();
}

const schema = (answer: unknown) => ({ '~standard': { validate: () => answer } });

describe('SCHEMA_VALIDATION_PIPE', () => {
  it('imports no schema library', () => {
    // The plugin model forbids that this plugin depends on another one for it.
    expect(SCHEMA_VALIDATION_PIPE).not.toMatch(/from '(zod|valibot)'/);
    expect(SCHEMA_VALIDATION_PIPE).toContain('export class SchemaValidationPipe');
  });

  it('returns the parsed value, from a synchronous or an asynchronous schema', async () => {
    const Pipe = loadPipe();
    expect(await new Pipe(schema({ value: { a: 1 } })).transform({})).toEqual({ a: 1 });
    expect(await new Pipe(schema(Promise.resolve({ value: 2 }))).transform({})).toBe(2);
  });

  it('names the field of each issue, with the path of zod (keys) and of valibot (objects with a key)', async () => {
    const Pipe = loadPipe();
    const refusal = (path: unknown) => new Pipe(schema({ issues: [{ message: 'no', path }] })).transform({});
    await expect(refusal(['tags', 0])).rejects.toThrow('[{"field":"tags.0","message":"no"}]');
    await expect(refusal([{ key: 'tags' }, { key: 0 }])).rejects.toThrow('[{"field":"tags.0","message":"no"}]');
    await expect(refusal(undefined)).rejects.toThrow('[{"field":"","message":"no"}]');
  });
});
