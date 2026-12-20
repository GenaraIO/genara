import { describe, expect, it } from 'bun:test';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { lintDeclaration, previewConstraintIssues, previewDeclaration } from '@genara-io/plugin-sdk/declaration';
import { assertManifestInSync, runStack, stubSpec } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import committed from '../plugin.json';
import module from '../src/apply';

const load = (raw: unknown) => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};
const manifest = load(committed);
const ref = { kind: 'plugin', pluginId: manifest.id, style: 'ozzo' } as const;

describe('genara/ozzo-validation', () => {
  it('plugin.json is the output of src/manifest.ts (run `bun run manifest` after a change)', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('declares one Go style', () => {
    expect(manifest.contributes.modelDeclaration?.language).toBe('go');
    expect(lintDeclaration(manifest.contributes.modelDeclaration!)).toEqual([]);
    expect(manifest.contributes.declarationStyles?.map((style) => style.id)).toEqual(['ozzo']);
  });

  it('previews a data type in its style', () => {
    const code = previewDeclaration({ ref, contributors: [manifest], name: 'signup', fields: [{ name: 'email', type: 'STRING', isRequired: true, isArray: false, constraints: { format: 'email' } }] });
    expect(code).toContain('\t\tvalidation.Field(&v.Email, validation.NotNil, validation.NilOrNotEmpty, is.EmailFormat),');
  });

  it('renders every constraint the spec has but a step', () => {
    const issues = previewConstraintIssues({
      ref,
      contributors: [manifest],
      fields: [{ name: 'size', type: 'DOUBLE', isRequired: true, isArray: false, constraints: { minimum: 1, maximum: 9, multipleOf: 2 } }],
    });
    expect(issues).toEqual([{ field: 'size', skipped: [{ name: 'multipleOf', reason: 'unsupported' }] }]);
  });

  it('writes no file of its own', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, { plugins: [{ manifest, module }], services: [{ id: 'svc-api' }], spec: stubSpec(), specData: MINI_SPEC });
    expect(result.errors).toEqual([]);
    expect(Object.keys(store.snapshot())).toEqual(['.genara/spec.json']);
  });
});
