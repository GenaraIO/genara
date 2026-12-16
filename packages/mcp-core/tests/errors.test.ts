import { describe, expect, test } from 'bun:test';
import { describeFailure, ERROR_REMEDIES } from '../src/errors';

// The shape project-service actually sends (service-token-guard toProblemDetails): no `message`.
const problem = (extra: Record<string, unknown>) => ({
  title: 'Bad Request',
  status: 400,
  traceId: 't-1',
  ...extra,
});

describe('describeFailure', () => {
  test('names the code of a problem-details body', () => {
    expect(describeFailure(problem({ code: 'ERR_WORKFLOW_NAME_EXISTS' }))).toBe('ERR_WORKFLOW_NAME_EXISTS');
  });

  test('adds every rejected field with its own code and bound', () => {
    expect(
      describeFailure(
        problem({
          code: 'ERR_VALIDATION',
          details: [
            { field: 'name', code: 'ERR_WORKFLOW_NAME_INVALID' },
            { field: 'description', code: 'ERR_TOO_LONG', params: { max: 500 } },
            { code: 'ERR_NO_FIELD' },
            { field: 'ignored' },
          ],
        }),
      ),
    ).toBe('ERR_VALIDATION — name: ERR_WORKFLOW_NAME_INVALID — description: ERR_TOO_LONG {"max":500} — ?: ERR_NO_FIELD');
  });

  test('keeps the params of the top-level code, and drops empty ones', () => {
    expect(describeFailure(problem({ code: 'ERR_LIMIT', params: { max: 3 } }))).toBe('ERR_LIMIT {"max":3}');
    expect(describeFailure(problem({ code: 'ERR_LIMIT', params: {} }))).toBe('ERR_LIMIT');
  });

  test('still reads a plain message, single or many', () => {
    expect(describeFailure({ message: 'slug is taken' })).toBe('slug is taken');
    expect(describeFailure({ message: ['a', 'b'] })).toBe('a; b');
  });

  test('says how to fix a body on a method without one', () => {
    expect(
      describeFailure(problem({ code: 'ERR_VALIDATION', details: [{ field: 'bodyDatatypeId', code: 'ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED' }] })),
    ).toBe(`ERR_VALIDATION — bodyDatatypeId: ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED — fix: ${ERROR_REMEDIES.ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED}`);
    expect(ERROR_REMEDIES.ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED).toContain('/:id');
  });

  test('names each remedy once, for a top-level code and for details without one', () => {
    const both = [
      { field: 'bodyDatatypeId', code: 'ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED' },
      { field: 'formDatatypeId', code: 'ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED' },
    ];
    expect(describeFailure({ details: both })).toBe(
      `bodyDatatypeId: ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED — formDatatypeId: ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED — fix: ${ERROR_REMEDIES.ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED}`,
    );
    expect(describeFailure(problem({ code: 'ERR_ENDPOINT_IN_USE' }))).toBe(`ERR_ENDPOINT_IN_USE — fix: ${ERROR_REMEDIES.ERR_ENDPOINT_IN_USE}`);
  });

  test('every remedy is one short sentence', () => {
    for (const remedy of Object.values(ERROR_REMEDIES)) {
      expect(remedy.length).toBeLessThanOrEqual(240);
      expect(remedy.endsWith('.')).toBe(true);
    }
  });

  test('says nothing when the body names no reason', () => {
    expect(describeFailure(null)).toBeUndefined();
    expect(describeFailure('text')).toBeUndefined();
    expect(describeFailure({ error: 'other' })).toBeUndefined();
  });
  test('the plugin config and field type codes carry where the valid values are', () => {
    expect(describeFailure({ code: 'ERR_PLUGIN_CONFIG_INVALID' })).toContain('list_catalog_plugins');
    expect(describeFailure({ code: 'ERR_FIELD_TYPE_UNKNOWN' })).toContain('list_field_types');
  });
});
