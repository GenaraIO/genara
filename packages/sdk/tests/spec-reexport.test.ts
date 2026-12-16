import { expect, it } from 'bun:test';
import * as facade from '../spec/index.js';
import * as spec from '@genara-io/sdk-spec';

it('re-exports the spec package as the same instances', () => {
  expect(facade.ProjectSpecificationSchema).toBe(spec.ProjectSpecificationSchema);
  expect(facade.SPEC_VERSION).toBe(spec.SPEC_VERSION);
});
