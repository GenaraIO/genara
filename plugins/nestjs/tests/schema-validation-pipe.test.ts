import { describe, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { SCHEMA_VALIDATION_PIPE } from '../src/schema-validation-pipe';

/**
 * The pipe is copied byte for byte from the frozen template.
 * The parity proof CANNOT check this. It runs MINI_SPEC, where no data type carries a schema style,
 * so the template renders the file on neither side.
 * This suite is the replacement. It pins the content to the measurement (render of 2026-08-26 with dt-customer on `zod`).
 *
 * Unlike README and .env-example, there is NOTHING to fix here. The file was correct.
 */
describe('SCHEMA_VALIDATION_PIPE', () => {
  it('ist byte-gleich mit dem gemessenen Render des Templates', () => {
    expect(Buffer.byteLength(SCHEMA_VALIDATION_PIPE)).toBe(780);
    expect(createHash('sha1').update(SCHEMA_VALIDATION_PIPE).digest('hex')).toBe(
      '3f0e0142ec9feec6bf492b5c0900d1e604c2868d',
    );
  });

  it('haengt an keiner Schema-Bibliothek', () => {
    // The type is structural. Importing zod here would make this plugin depend on another plugin.
    // The plugin model forbids exactly that.
    expect(SCHEMA_VALIDATION_PIPE).toContain('type ParsableSchema = {');
    expect(SCHEMA_VALIDATION_PIPE).not.toContain("from 'zod'");
    expect(SCHEMA_VALIDATION_PIPE).toContain('export class SchemaValidationPipe');
  });
});
