import { describe, expect, it } from 'bun:test';

import { renderBundle, type RenderContext } from '../src/render/renderer';
import { DEMO_SPEC } from '../src/testing/demo-spec';

// The rendering engine: every generated file comes out of here, and every node kind is a
// promise a plugin author writes against. What a directive DOES is the contract -- a `lines`
// node that silently drops its fallback, or an `indent` that pads a blank line, shows up as
// broken generated code in someone else's project.
const context = (options: Record<string, unknown> = {}): RenderContext => ({
  spec: DEMO_SPEC,
  serviceId: 'svc-api',
  options,
  enabledPluginIds: ['zod', 'prisma'],
});

// One artifact, one content node: the smallest thing that exercises a directive end to end.
const render = (
  content: unknown,
  options: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) =>
  renderBundle(
    {
      formatVersion: 3,
      artifacts: [{ path: 'out.txt', content }],
      ...extra,
    } as never,
    context(options),
    'demo',
  );

const text = (content: unknown, options?: Record<string, unknown>, extra?: Record<string, unknown>) =>
  render(content, options, extra).files[0]!.content;

describe('the lines directive', () => {
  it('joins the named option', () => {
    expect(text({ kind: 'lines', fromOption: 'imports' }, { imports: ['a', 'b'] })).toBe('a\nb');
  });

  // An EMPTY array counts as absent, not as "render nothing": a plugin that turned its option
  // off should get the fallback, the same as one that never set it.
  it.each([
    ['an unset option', {}],
    ['an empty array', { imports: [] }],
    ['a value that is not an array', { imports: 'a,b' }],
  ])('falls back for %s', (_label, options) => {
    expect(text({ kind: 'lines', fromOption: 'imports', fallback: ['fb'] }, options)).toBe('fb');
  });

  it('renders nothing when there is neither a value nor a fallback', () => {
    expect(text({ kind: 'lines', fromOption: 'imports' })).toBe('');
  });

  it('stringifies whatever the option holds', () => {
    expect(text({ kind: 'lines', fromOption: 'ports' }, { ports: [1, 2] })).toBe('1\n2');
  });
});

describe('the json-object directive', () => {
  // Only the keys the plugin names, and only those the config actually holds -- a key the
  // manifest lost must not reappear in the generated file.
  it('picks the named options and skips the ones that are not set', () => {
    const out = text(
      { kind: 'json-object', fromOptions: ['semi', 'width', 'gone'] },
      { semi: true, width: 100, unrelated: 'x' },
    );

    expect(JSON.parse(out)).toEqual({ semi: true, width: 100 });
  });

  it('wraps the object in the prefix and suffix the plugin asked for', () => {
    const out = text(
      { kind: 'json-object', fromOptions: ['semi'], prefix: 'export default ', suffix: ';\n' },
      { semi: true },
    );

    expect(out).toBe('export default {\n  "semi": true\n};\n');
  });

  it('ends with a newline when no suffix is given', () => {
    expect(text({ kind: 'json-object', fromOptions: ['semi'] }, { semi: true }).endsWith('\n')).toBe(
      true,
    );
  });
});

describe('concat and indent', () => {
  it('joins the parts in order, with nothing between them', () => {
    expect(text({ kind: 'concat', parts: ['a', { kind: 'text', value: 'b' }, 'c'] })).toBe('abc');
  });

  it('pads every line by the given width', () => {
    expect(text({ kind: 'indent', by: 2, body: 'a\nb' })).toBe('  a\n  b');
  });

  // A blank line stays blank: padding it would leave trailing whitespace in generated code,
  // which every linter in the catalogue then complains about.
  it('leaves an empty line empty instead of padding it', () => {
    expect(text({ kind: 'indent', by: 4, body: 'a\n\n   \nb' })).toBe('    a\n\n   \n    b');
  });
});

describe('the when directive', () => {
  const node = (otherwise?: unknown) => ({
    kind: 'when',
    cases: [{ condition: { 'dataType.name': 'Invoice' }, then: 'yes' }],
    ...(otherwise === undefined ? {} : { otherwise }),
  });

  it('renders the first case that matches', () => {
    expect(
      text({
        kind: 'forEach',
        over: 'dataType',
        body: node(),
        join: ',',
      }),
    ).toBe('yes,');
  });

  it('falls through to otherwise when nothing matches', () => {
    expect(text(node('no'))).toBe('no');
  });

  // No otherwise is an empty string, not a crash: a conditional block that simply does not
  // apply is the normal case.
  it('renders nothing when nothing matches and there is no otherwise', () => {
    expect(text(node())).toBe('');
  });
});

describe('forEach over each collection', () => {
  it('walks the data types of the service', () => {
    expect(text({ kind: 'forEach', over: 'dataType', body: '{dataType.name}', join: ',' })).toBe(
      'Invoice,Customer',
    );
  });

  it('walks the endpoints, with the method in both spellings', () => {
    expect(
      text({ kind: 'forEach', over: 'endpoint', body: '{method}:{Method}:{operation}', join: ' ' }),
    ).toBe('GET:Get:findAll GET:Get:findOne POST:Post:create DELETE:Delete:remove');
  });

  it('walks the services with their name and port', () => {
    expect(
      text({ kind: 'forEach', over: 'service', body: '{service.name}:{service.port}', join: ',' }),
    ).toBe('billing-api:3000');
  });

  it('walks the plugins the project enabled', () => {
    expect(text({ kind: 'forEach', over: 'enabledPlugin', body: '{plugin.id}', join: '+' })).toBe(
      'zod+prisma',
    );
  });

  // Fields are only iterable INSIDE a data type -- the enclosing scope names which one.
  it('walks the fields of the enclosing data type', () => {
    const out = text({
      kind: 'forEach',
      over: 'dataType',
      body: {
        kind: 'concat',
        parts: [
          '{dataType.name}:',
          { kind: 'forEach', over: 'field', body: '{field.name}', join: '|' },
        ],
      },
      join: ' ',
    });

    expect(out).toBe('Invoice:id|amount|dueDate|tags|customerEmail Customer:id|name|active');
  });

  it('splits required from optional fields', () => {
    const of = (over: string) =>
      text({
        kind: 'forEach',
        over: 'dataType',
        when: { 'dataType.name': 'Invoice' },
        body: { kind: 'forEach', over, body: '{field.name}', join: ',' },
      });

    expect(of('requiredField')).toBe('id,amount,customerEmail');
    expect(of('optionalField')).toBe('dueDate,tags');
  });

  // Outside a data type there is no owner, so the list is empty rather than every field of
  // every type -- which would silently generate the wrong file.
  it('yields nothing for fields outside a data type', () => {
    expect(text({ kind: 'forEach', over: 'field', body: '{field.name}' })).toBe('');
  });

  it('carries the field flags into scope', () => {
    const out = text({
      kind: 'forEach',
      over: 'dataType',
      when: { 'dataType.name': 'Invoice' },
      body: {
        kind: 'forEach',
        over: 'field',
        when: { 'field.pii': true },
        body: '{field.name}:{field.isRequired}:{field.isArray}:{owner}',
        join: ',',
      },
    });

    expect(out).toBe('customerEmail:true:false:Invoice');
  });

  // An empty result renders `empty` if there is one, and nothing otherwise -- a list header
  // with no items under it would otherwise end up in the generated file.
  it('renders the empty branch when the filter leaves nothing', () => {
    const node = (empty?: unknown) => ({
      kind: 'forEach',
      over: 'dataType',
      when: { 'dataType.name': 'Nope' },
      body: '{dataType.name}',
      ...(empty === undefined ? {} : { empty }),
    });

    expect(text(node('// none'))).toBe('// none');
    expect(text(node())).toBe('');
  });
});

describe('sub-templates', () => {
  const bundle = (body: unknown, params?: string[]) => ({
    subTemplates: { greet: { body, ...(params ? { params } : {}) } },
  });

  it('fills the arguments against the CALLER scope, not literally', () => {
    const out = text(
      {
        kind: 'forEach',
        over: 'dataType',
        body: { kind: 'use', template: 'greet', with: { who: '{dataType.name}' } },
        join: ',',
      },
      {},
      bundle('hi {who}'),
    );

    expect(out).toBe('hi Invoice,hi Customer');
  });

  it('refuses a template that was never declared', () => {
    expect(() => text({ kind: 'use', template: 'missing' })).toThrow('unknown sub-template');
  });

  // A declared parameter with no argument is a mistake in the bundle, and it has to surface at
  // render time -- an unfilled placeholder would otherwise reach the generated file.
  it('names the parameters an invocation left out', () => {
    expect(() => text({ kind: 'use', template: 'greet' }, {}, bundle('hi {who}', ['who']))).toThrow(
      'missing parameter(s) who',
    );
  });

  // Sub-templates are not recursive, and the depth cap is what says so out loud instead of
  // hanging the render.
  it('stops a self-referencing sub-template at the depth cap', () => {
    expect(() =>
      text({ kind: 'use', template: 'greet' }, {}, bundle({ kind: 'use', template: 'greet' })),
    ).toThrow('sub-template nesting exceeded 8');
  });
});

describe('artifacts', () => {
  // One artifact per item of the collection, and the path carries the placeholder -- this is
  // how a plugin writes one file per data type.
  it('renders one file per item, with the name in the path', () => {
    const report = renderBundle(
      {
        formatVersion: 3,
        artifacts: [
          { path: 'src/{dataType.name|kebab}.ts', forEach: 'dataType', content: '{dataType.name}' },
        ],
      } as never,
      context(),
      'demo',
    );

    expect(report.files.map((file) => file.path)).toEqual(['src/invoice.ts', 'src/customer.ts']);
    expect(report.files[0]!.pluginId).toBe('demo');
  });

  it('skips an artifact whose condition does not hold', () => {
    const report = renderBundle(
      {
        formatVersion: 3,
        artifacts: [
          {
            path: 'src/{dataType.name}.ts',
            forEach: 'dataType',
            when: { 'dataType.name': 'Invoice' },
            content: 'x',
          },
        ],
      } as never,
      context(),
      'demo',
    );

    expect(report.files.map((file) => file.path)).toEqual(['src/Invoice.ts']);
  });

  // Without forEach the scope is the service itself, so a single file comes out.
  it('renders a single file when the artifact iterates nothing', () => {
    const report = render('x');

    expect(report.files).toHaveLength(1);
    expect(report.files[0]!.path).toBe('out.txt');
  });

  // Unresolved placeholders are collected, deduplicated and REPORTED rather than swallowed:
  // they are the difference between a template bug and a mysterious generated file.
  it('reports every unresolved placeholder once, from the path as well', () => {
    const report = renderBundle(
      {
        formatVersion: 3,
        artifacts: [{ path: '{nope}.ts', content: '{alsoNope} {nope} {nope}' }],
      } as never,
      context(),
      'demo',
    );

    expect(report.unresolved.sort()).toEqual(['{alsoNope}', '{nope}']);
  });

  it('renders an empty bundle to no files at all', () => {
    const report = renderBundle({ formatVersion: 3 } as never, context(), 'demo');

    expect(report).toEqual({ files: [], unresolved: [] });
  });
});
