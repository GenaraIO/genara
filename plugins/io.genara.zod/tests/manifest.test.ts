import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { previewConstraintIssues, previewDeclaration, type FieldConstraints } from '@genara-io/plugin-sdk/declaration';
import { assertManifestInSync } from '@genara-io/plugin-testing';
import committed from '../plugin.json';
import { manifestSource } from '../src/manifest';
import { RECOGNIZES } from '../src/recognizes';
import { SELECTOR, ZOD_CONSTRAINTS, ZOD_TYPES, type SpecTypeId } from '../src/types';

describe('io.genara.zod manifest', () => {
  it('plugin.json is the output of src/manifest.ts (run `bun run manifest` after a change)', async () => {
    await assertManifestInSync(`${import.meta.dir}/..`);
  });

  it('validates against the SDK schema', () => {
    expect(parseManifestV2(committed).ok).toBe(true);
  });

  it('renders every type in the table, with no preview twin beside it', () => {
    const { typeMappings = {}, modelDeclaration, declarationStyles = [] } = manifestSource.contributes ?? {};

    for (const [id, expression] of Object.entries(ZOD_TYPES)) {
      expect(typeMappings[id as SpecTypeId]?.[SELECTOR]?.type).toBe(expression);
    }
    expect(Object.keys(typeMappings)).toHaveLength(Object.keys(ZOD_TYPES).length);

    // The frontend renders this declaration through plugin-sdk/declaration; a second,
    // hand-kept copy of it under the style is what used to drift.
    expect(modelDeclaration?.strategy).toBe(SELECTOR.split('+')[1] ?? '');
    expect(declarationStyles[0]).not.toHaveProperty('preview');
  });

  it('the reading direction only adds what inverting the table cannot say', () => {
    // Only a bare `z.<builder>()` inverts, as the importer's reader has it; a chain such as DATE's transform does not.
    const generated = new Set(
      Object.values(ZOD_TYPES).flatMap((expression) => /^z\.([A-Za-z]\w*)\(\)$/.exec(expression)?.slice(1) ?? []),
    );
    for (const builder of Object.keys(RECOGNIZES.alsoReads)) {
      expect(generated.has(builder)).toBe(false);
    }
    for (const expression of Object.keys(RECOGNIZES.preferOnRead)) {
      const owners = Object.entries(ZOD_TYPES).filter(([, e]) => e === expression);
      expect(owners.length).toBeGreaterThan(1);
    }
  });

  it('renders field constraints as zod checks, unique items as a refine', () => {
    const input = {
      ref: { kind: 'plugin' as const, pluginId: manifestSource.id, style: 'zod' },
      contributors: [(parseManifestV2(committed) as { manifest: PluginManifestV2 }).manifest],
      name: 'User',
      fields: [
        { name: 'name', type: 'STRING', isRequired: true, isArray: false, constraints: { minLength: 5, maxLength: 10 } },
        { name: 'mail', type: 'STRING', isRequired: false, isArray: false, constraints: { format: 'email' as const } },
        { name: 'tags', type: 'STRING', isRequired: true, isArray: true, constraints: { pattern: '^[a-z]+$', minItems: 1, uniqueItems: true } },
        { name: 'age', type: 'INTEGER', isRequired: true, isArray: false, constraints: { minimum: 0, exclusiveMaximum: 150, multipleOf: 1 } },
      ],
    };
    const code = previewDeclaration(input);
    expect(code).toContain('  name: z.string().min(5).max(10),');
    expect(code).toContain('  mail: z.email().optional(),');
    expect(code).toContain(`  tags: z.array(z.string().regex(/^[a-z]+$/u)).min(1)${ZOD_CONSTRAINTS.uniqueItems.check},`);
    expect(code).toContain('  age: z.number().int().gte(0).lt(150).multipleOf(1),');
    expect(previewConstraintIssues(input)).toEqual([]);
  });

  it('the unique-items refine compares by value, as JSON Schema does', () => {
    let predicate: (items: unknown[]) => boolean = () => false;
    let params: unknown;
    const array = {
      refine(check: typeof predicate, options: unknown) {
        predicate = check;
        params = options;
        return array;
      },
    };
    // Runs the rendered text itself against a stand-in for z.array(), so the test needs no zod.
    new Function('array', `return array${ZOD_CONSTRAINTS.uniqueItems.check}`)(array);

    expect(params).toEqual({ error: 'Items must be unique' });
    expect(predicate(['a', 'b'])).toBe(true);
    expect(predicate(['a', 'a'])).toBe(false);
    expect(predicate([1, '1'])).toBe(true);
    expect(predicate([new Date(0), new Date(0)])).toBe(false);
    expect(predicate([{ street: 'a' }, { street: 'a' }])).toBe(false);
    expect(predicate([{ street: 'a' }, { street: 'b' }])).toBe(true);
    expect(predicate([{ amount: 1n }, { amount: 1n }])).toBe(false);
    expect(predicate([1n, 2n])).toBe(true);
    expect(predicate([{ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }])).toBe(false);
    expect(predicate([[1, 2], [2, 1]])).toBe(true);
  });

  it('renders the network and date formats as builders and the text checks as string checks', () => {
    const field = (name: string, constraints: FieldConstraints, isArray = false) => ({ name, type: 'STRING', isRequired: true, isArray, constraints });
    const input = {
      ref: { kind: 'plugin' as const, pluginId: manifestSource.id, style: 'zod' },
      contributors: [(parseManifestV2(committed) as { manifest: PluginManifestV2 }).manifest],
      name: 'Host',
      fields: [
        field('at', { format: 'date-time' }),
        field('day', { format: 'date' }),
        field('clock', { format: 'time' }),
        field('v4', { format: 'ipv4' }),
        field('v6', { format: 'ipv6' }, true),
        field('host', { format: 'hostname', endsWith: '.example.com' }),
        field('code', { startsWith: "ord_'", includes: '-' }),
      ],
    };
    const code = previewDeclaration(input);
    expect(code).toContain('  at: z.iso.datetime({ offset: true }),');
    expect(code).toContain('  day: z.iso.date(),');
    expect(code).toContain('  clock: z.iso.time(),');
    expect(code).toContain('  v4: z.ipv4(),');
    expect(code).toContain('  v6: z.array(z.ipv6()),');
    expect(code).toContain("  host: z.hostname().endsWith('.example.com'),");
    expect(code).toContain("  code: z.string().startsWith('ord_\\'').includes('-'),");
    expect(previewConstraintIssues(input)).toEqual([]);
  });
});
