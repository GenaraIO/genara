import { describe, expect, it } from 'bun:test';
import { Command } from 'commander';
import { acceptShortFields, parseShortField } from '../src/commander';
import { resolveNames } from '../src/names';

const parseJson = (value: string): unknown => JSON.parse(value);
const collect = (value: string, previous: unknown[] | undefined): unknown[] => [...(previous ?? []), parseJson(value)];

describe('fields in short', () => {
  it('read name:TYPE, [] for a list and ? for an optional field', () => {
    expect(parseShortField('item:STRING')).toEqual({ name: 'item', type: 'STRING', isRequired: true, isArray: false });
    expect(parseShortField('tags:STRING[]?')).toEqual({ name: 'tags', type: 'STRING', isRequired: false, isArray: true });
    expect(parseShortField('pet?:Pet')).toEqual({ name: 'pet', type: 'Pet', isRequired: false, isArray: false });
    expect(parseShortField('{"name":"x","type":"STRING"}')).toBeNull();
  });

  it('go into --fields next to JSON, and --field is the same option', async () => {
    const program = new Command('genara').exitOverride();
    let fields: unknown;
    program
      .command('create')
      .option('--fields <json...>', 'the fields', collect)
      .action((options: { fields: unknown }) => void (fields = options.fields));
    acceptShortFields(program);
    await program.parseAsync(['create', '--field', 'item:STRING', '--fields', '{"name":"total","type":"DOUBLE","isRequired":true,"isArray":false}', 'tags:STRING[]?'], { from: 'user' });
    expect(fields).toEqual([
      { name: 'item', type: 'STRING', isRequired: true, isArray: false },
      { name: 'total', type: 'DOUBLE', isRequired: true, isArray: false },
      { name: 'tags', type: 'STRING', isRequired: false, isArray: true },
    ]);
  });

  it('name a data type of the project as the type of a field, sent by its name as the platform takes it', async () => {
    const request = { method: 'POST', path: '/project-service/p/data-types', body: { name: 'Basket', fields: [{ name: 'pet', type: 'Pet' }, { name: 'item', type: 'STRING' }] } };
    const resolved = await resolveNames(request, async () => [{ id: '7607741b-b8e4-4b23-b135-f7f994fbe733', name: 'Pet' }]);
    expect(resolved.body).toEqual({ name: 'Basket', fields: [{ name: 'pet', type: 'Pet' }, { name: 'item', type: 'STRING' }] });
  });
});

describe('a word for an option', () => {
  it('model search order is model search --q order; option values stay as they are', async () => {
    const { wordAsOption } = await import('../src/commander');
    const program = new Command('genara');
    program.command('model').command('search').option('--q <value>').option('--scope <value>');
    expect(wordAsOption(program, ['model', 'search', 'order'], ['model', 'search'], '--q')).toEqual(['model', 'search', '--q', 'order']);
    expect(wordAsOption(program, ['model', 'search', '--scope', 'service', 'order'], ['model', 'search'], '--q')).toEqual(['model', 'search', '--scope', 'service', '--q', 'order']);
    expect(wordAsOption(program, ['model', 'search', '--q', 'x'], ['model', 'search'], '--q')).toEqual(['model', 'search', '--q', 'x']);
  });
});
