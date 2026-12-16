import { describe, expect, it } from 'bun:test';
import { ProjectSpecificationSchema } from '@genara-io/model';
import { MINI_SPEC } from '../src/testing/mini-spec';

describe('mini-spec fixture', () => {
  it('is a valid v8 ProjectSpecification', () => {
    const result = ProjectSpecificationSchema.safeParse(MINI_SPEC);
    if (!result.success) {
      throw new Error(result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n'));
    }
    expect(result.success).toBe(true);
  });
});
