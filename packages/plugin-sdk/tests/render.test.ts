import { describe, expect, it } from 'bun:test';
import { fill, fillStrict, HELPER_NAMES, HELPERS } from '../src/render/placeholders';
import { declaredPaths, matches, type ContentNode } from '../src/render/directives';
import { fileConflicts, renderBundle, type RenderContext } from '../src/render/renderer';
import { DEMO_SPEC } from '../src/testing/demo-spec';

const context = (options: Record<string, unknown> = {}): RenderContext => ({
  spec: DEMO_SPEC,
  serviceId: 'svc-api',
  options,
  enabledPluginIds: ['zod'],
});

describe('placeholders', () => {
  it('applies helper chains left to right', () => {
    expect(fill('{name|kebab|plural}', { name: 'InvoiceItem' }).text).toBe('invoice-items');
    expect(fill('{name|pascal}', { name: 'invoice_item' }).text).toBe('InvoiceItem');
    expect(fill('{name|constant}', { name: 'invoiceItem' }).text).toBe('INVOICE_ITEM');
  });

  it('pluralises the cases that actually occur', () => {
    expect(HELPERS.plural('invoice')).toBe('invoices');
    expect(HELPERS.plural('category')).toBe('categories');
    expect(HELPERS.plural('address')).toBe('addresses');
    expect(HELPERS.plural('box')).toBe('boxes');
    expect(HELPERS.singular('categories')).toBe('category');
    expect(HELPERS.singular('invoices')).toBe('invoice');
  });

  it('reports an unknown key instead of emptying it', () => {
    const result = fill('{missing}', {});
    expect(result.text).toBe('{missing}');
    expect(result.unresolved).toEqual(['{missing}']);
  });

  // Measured, not assumed: `fill` reports EVERY occurrence of an unknown key.
  // Duplicates are removed one level up, in `renderBundle`.
  // Code that calls `fill` directly gets a list with repeats, and the `fillStrict` message names the token twice.
  it('reports every occurrence of an unknown key', () => {
    const result = fill('{missing} and {missing} again', {});

    expect(result.unresolved).toEqual(['{missing}', '{missing}']);
    expect(result.text).toBe('{missing} and {missing} again');
  });

  // A dangling pipe does not pass the first regex (it needs letters after the `|`).
  // It does pass the trailing check, which inspects everything in braces.
  // That check also removes duplicates, so the same typo does not repeat in the build log.
  it('catches a trailing pipe in the second pass, once', () => {
    const result = fill('{name|} and {name|}', { name: 'X' });

    expect(result.unresolved).toEqual(['{name|}']);
    expect(result.text).toBe('{name|} and {name|}');
  });

  // Braces in generated code are not placeholders.
  // One space or punctuation mark inside is enough for the trailing check to leave them alone.
  it('leaves a brace with a space or punctuation alone', () => {
    expect(fill('{na me}', {}).unresolved).toEqual([]);
    expect(fill('{ a: 1 }', {}).unresolved).toEqual([]);
  });

  it('reports an unknown helper — a typo must not pass as literal text', () => {
    const result = fill('{name|kebap}', { name: 'X' });
    expect(result.unresolved).toEqual(['{name|kebap}']);
  });

  it('leaves object and block braces of generated code alone', () => {
    const source = 'export const x = { a: 1 };\nfunction f() { return 1; }';
    expect(fill(source, {}).unresolved).toEqual([]);
  });

  it('fillStrict throws, so output can never ship a placeholder', () => {
    expect(() => fillStrict('{nope}', {})).toThrow(/unresolved placeholder/);
  });
});

describe('conditions', () => {
  it('compares equality, membership and negation', () => {
    expect(matches({ a: 1 }, { a: 1 })).toBe(true);
    expect(matches({ a: 1 }, { a: 2 })).toBe(false);
    expect(matches({ a: { in: [1, 2] } }, { a: 2 })).toBe(true);
    expect(matches({ a: { not: 1 } }, { a: 2 })).toBe(true);
    expect(matches(undefined, {})).toBe(true);
  });

  it('requires every entry to hold', () => {
    expect(matches({ a: 1, b: 2 }, { a: 1, b: 2 })).toBe(true);
    expect(matches({ a: 1, b: 2 }, { a: 1, b: 3 })).toBe(false);
  });
});

describe('renderer', () => {
  it('iterates a finite spec collection', () => {
    const bundle = {
      formatVersion: 3 as const,
      artifacts: [
        {
          path: 'out.txt',
          content: {
            kind: 'forEach' as const,
            over: 'dataType' as const,
            body: '{name}',
            join: ',',
          } satisfies ContentNode,
        },
      ],
    };

    const report = renderBundle(bundle, context(), 'p');
    expect(report.files[0]?.content).toBe('Invoice,Customer');
  });

  it('renders one file per item when the artifact itself iterates', () => {
    const bundle = {
      formatVersion: 3 as const,
      artifacts: [{ path: 'src/{name|kebab}.ts', forEach: 'dataType' as const, content: '// {name}' }],
    };

    const report = renderBundle(bundle, context(), 'p');
    expect(report.files.map((file) => file.path)).toEqual(['src/invoice.ts', 'src/customer.ts']);
  });

  it('filters with when, and falls back with empty', () => {
    const bundle = {
      formatVersion: 3 as const,
      artifacts: [
        {
          path: 'out.txt',
          content: {
            kind: 'forEach' as const,
            over: 'endpoint' as const,
            when: { 'endpoint.requiresAuth': true },
            body: '{operation} ',
            empty: 'none',
          } satisfies ContentNode,
        },
      ],
    };

    expect(renderBundle(bundle, context(), 'p').files[0]?.content).toBe('create remove ');
  });

  it('expands sub-templates with parameters', () => {
    const bundle = {
      formatVersion: 3 as const,
      subTemplates: { greet: { params: ['who'], body: 'hello {who}' } },
      artifacts: [
        {
          path: 'out.txt',
          content: { kind: 'use' as const, template: 'greet', with: { who: '{name}' } },
          forEach: 'dataType' as const,
        },
      ],
    };

    expect(renderBundle(bundle, context(), 'p').files[0]?.content).toBe('hello Invoice');
  });

  it('rejects a sub-template call missing a parameter', () => {
    const bundle = {
      formatVersion: 3 as const,
      subTemplates: { greet: { params: ['who'], body: '{who}' } },
      artifacts: [{ path: 'out.txt', content: { kind: 'use' as const, template: 'greet' } }],
    };

    expect(() => renderBundle(bundle, context(), 'p')).toThrow(/missing parameter/);
  });

  it('rejects an unknown sub-template', () => {
    const bundle = {
      formatVersion: 3 as const,
      artifacts: [{ path: 'out.txt', content: { kind: 'use' as const, template: 'nope' } }],
    };

    expect(() => renderBundle(bundle, context(), 'p')).toThrow(/unknown sub-template/);
  });

  it('stops runaway nesting — sub-templates are not recursive', () => {
    const bundle = {
      formatVersion: 3 as const,
      subTemplates: { loop: { body: { kind: 'use' as const, template: 'loop' } } },
      artifacts: [{ path: 'out.txt', content: { kind: 'use' as const, template: 'loop' } }],
    };

    expect(() => renderBundle(bundle, context(), 'p')).toThrow(/nesting exceeded/);
  });

  it('builds a json object from the chosen options only', () => {
    const bundle = {
      formatVersion: 3 as const,
      artifacts: [
        {
          path: '.rc',
          content: { kind: 'json-object' as const, fromOptions: ['semi', 'width'] },
        },
      ],
    };

    const report = renderBundle(bundle, context({ semi: false, width: 4, secret: 'x' }), 'p');
    expect(JSON.parse(report.files[0]!.content)).toEqual({ semi: false, width: 4 });
  });

  it('falls back when a list option is empty', () => {
    const bundle = {
      formatVersion: 3 as const,
      artifacts: [
        {
          path: '.ignore',
          content: { kind: 'lines' as const, fromOption: 'paths', fallback: ['dist'] },
        },
      ],
    };

    expect(renderBundle(bundle, context({ paths: [] }), 'p').files[0]?.content).toBe('dist');
    expect(renderBundle(bundle, context({ paths: ['a', 'b'] }), 'p').files[0]?.content).toBe('a\nb');
  });

  it('names both owners when two plugins claim one path', () => {
    const files = [
      { path: 'src/x.ts', content: '', pluginId: 'a' },
      { path: 'src/x.ts', content: '', pluginId: 'b' },
      { path: 'src/y.ts', content: '', pluginId: 'a' },
    ];
    expect(fileConflicts(files)).toEqual(['src/x.ts claimed by a, b']);
  });
});

// The helper chain is the vocabulary a template author writes against; a name that silently
// does something else renames every generated symbol.
describe('every helper', () => {
  it.each([
    ['camel', 'invoice_item', 'invoiceItem'],
    ['pascal', 'invoice item', 'InvoiceItem'],
    ['kebab', 'InvoiceItem', 'invoice-item'],
    ['snake', 'InvoiceItem', 'invoice_item'],
    ['constant', 'invoiceItem', 'INVOICE_ITEM'],
    ['lower', 'InvoiceITEM', 'invoiceitem'],
    ['upper', 'invoiceItem', 'INVOICEITEM'],
    ['plural', 'invoice', 'invoices'],
    ['singular', 'invoices', 'invoice'],
  ])('%s turns %p into %p', (helper, input, expected) => {
    expect(HELPERS[helper as keyof typeof HELPERS](input)).toBe(expected);
  });

  // singular has to undo what plural does, including the endings that are not a bare `s`.
  it.each(['invoices', 'categories', 'addresses', 'boxes', 'batches', 'dishes'])(
    'singular(%p) undoes plural',
    (word) => {
      expect(HELPERS.plural(HELPERS.singular(word))).toBe(word);
    },
  );

  // A word that is already singular stays put -- otherwise `status` would become `statu`.
  it('leaves a word without a plural ending alone', () => {
    expect(HELPERS.singular('invoice')).toBe('invoice');
  });

  it('lists its own names, so an error message can name them', () => {
    expect([...HELPER_NAMES] as string[]).toEqual(Object.keys(HELPERS));
  });
});

describe('fillStrict', () => {
  // Used wherever the output must be complete: an unresolved token is an error, and the message
  // lists the helpers so a typo is fixable without opening the source.
  it('names the unresolved token and the helpers it knows', () => {
    expect(() => fillStrict('{missing}', {})).toThrow(/unresolved placeholder\(s\) \{missing\}/);
    expect(() => fillStrict('{missing}', {})).toThrow('known helpers:');
  });

  it('returns the filled text when everything resolved', () => {
    expect(fillStrict('{name|pascal}', { name: 'invoice_item' })).toBe('InvoiceItem');
  });
});

describe('declaredPaths', () => {
  // The basis for the ownedPaths check: every path an artifact list CAN write, without
  // rendering it. A plugin that writes outside what it declared is caught with this.
  it('lists every declared path, placeholders and all', () => {
    expect(
      declaredPaths([
        { path: 'src/{dataType.name}.ts', content: 'x' },
        { path: 'README.md', content: 'y' },
      ]),
    ).toEqual(['src/{dataType.name}.ts', 'README.md']);
  });

  it('answers an empty list for a bundle without artifacts', () => {
    expect(declaredPaths(undefined)).toEqual([]);
  });
});

describe('matches', () => {
  // No condition is "always", not "never" -- an artifact without a `when` has to render.
  it('holds when there is no condition at all', () => {
    expect(matches(undefined, { a: 1 })).toBe(true);
  });

  it('compares a plain value', () => {
    expect(matches({ a: 1 }, { a: 1 })).toBe(true);
    expect(matches({ a: 1 }, { a: 2 })).toBe(false);
  });

  it('supports in and not', () => {
    expect(matches({ a: { in: [1, 2] } }, { a: 2 })).toBe(true);
    expect(matches({ a: { in: [1, 2] } }, { a: 3 })).toBe(false);
    expect(matches({ a: { not: 1 } }, { a: 2 })).toBe(true);
    expect(matches({ a: { not: 1 } }, { a: 1 })).toBe(false);
  });

  // Every clause has to hold: a condition is an AND, so one false key is enough.
  it('requires every clause', () => {
    expect(matches({ a: 1, b: 2 }, { a: 1, b: 2 })).toBe(true);
    expect(matches({ a: 1, b: 2 }, { a: 1, b: 3 })).toBe(false);
  });

  // A key the scope does not carry is not a match -- silently treating it as one would render
  // a conditional block everywhere.
  it('does not match a key the scope has never heard of', () => {
    expect(matches({ missing: 1 }, {})).toBe(false);
  });
});
