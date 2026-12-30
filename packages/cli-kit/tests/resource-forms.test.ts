import { describe, expect, it } from 'bun:test';
import { expandResource, expandResources } from '../src/resource-forms';

const fieldsOf = (entry: Record<string, unknown>, name: string): unknown => expandResource(entry)['data-types'].find((type) => type.name === name)?.fields;

describe('a resource of a model file', () => {
  it('hands the old name of a field to its column only', () => {
    const parts = expandResource({ name: 'loan', fields: ['dueDate:DATE from=dueAt'] });
    expect(parts.tables[0]!.columns).toEqual(['id:uuid pk', 'due_date:timestamptz from=due_at']);
    expect(JSON.stringify(parts['data-types'])).not.toContain('from=');
    expect(() => expandResource({ name: 'loan', fields: ['a:STRING computed from=b'] })).toThrow('a computed field has no column');
  });

  it('stands for its table, its data types and five endpoints', () => {
    const parts = expandResource({
      name: 'article',
      fields: ['title:STRING unique min=1 max=100', 'authorId:STRING ref=authors on-delete=cascade filter fixed', 'note:STRING?', 'words:INTEGER default=0 min=0', 'state:ArticleState default=draft readonly filter', 'comments:INTEGER computed'],
      unique: ['authorId', 'title'],
      list: 'page',
    });
    expect(parts.tables).toEqual([{
      name: 'articles',
      columns: ['id:uuid pk', 'title:text unique', 'author_id:uuid ref=authors on-delete=cascade', 'note:text?', 'words:integer default=0', 'state:text default=draft'],
      indexes: [{ unique: true, columns: ['author_id', 'title'] }],
    }]);
    expect(parts['data-types']).toEqual([
      { name: 'ArticleInput', fields: ['title:STRING min=1 max=100', 'authorId:STRING min=1', 'note:STRING?', 'words:INTEGER? min=0'] },
      { name: 'ArticleUpdate', fields: ['title:STRING? min=1 max=100', 'note:STRING?', 'words:INTEGER? min=0'] },
      { name: 'Article', fields: ['id:STRING', 'title:STRING', 'authorId:STRING', 'note:STRING nullable', 'words:INTEGER', 'state:ArticleState', 'comments:INTEGER'] },
      { name: 'ArticleFilter', fields: ['limit:INTEGER? min=1 max=100', 'offset:INTEGER? min=0', 'authorId:STRING? min=1', 'state:ArticleState?'] },
      { name: 'ArticlePage', fields: ['items:Article[]', 'total:INTEGER'] },
    ]);
    expect(parts.endpoints.every((endpoint) => endpoint.flow === 'articles')).toBe(true);
    expect(parts.endpoints.map(({ flow: _flow, ...endpoint }) => endpoint)).toEqual([
      { name: 'create article', method: 'POST', path: '/articles', body: 'ArticleInput', response: '201 Article' },
      { name: 'list articles', method: 'GET', path: '/articles', query: 'ArticleFilter', response: '200 ArticlePage' },
      { name: 'get article', method: 'GET', path: '/articles/:id', response: '200 Article' },
      { name: 'update article', method: 'PATCH', path: '/articles/:id', body: 'ArticleUpdate', response: '200 Article' },
      { name: 'delete article', method: 'DELETE', path: '/articles/:id', response: 204 },
    ]);
  });

  it('gives its callers and flow to its endpoints and to those of the file below its path, unless they name their own', () => {
    const { endpoints } = expandResources('x.yaml', {
      resources: [{ name: 'article', callers: ['editor'], without: ['update', 'delete', 'create', 'get'], fields: ['title:STRING'] }],
      endpoints: [{ name: 'publish', method: 'POST', path: '/articles/:id/publish' }, { name: 'feed', path: '/articles/feed', callers: ['World'], flow: 'reading' }, { name: 'other', path: '/articles-old' }],
    });
    expect((endpoints as Record<string, unknown>[]).map(({ name, callers, flow }) => ({ name, callers, flow }))).toEqual([
      { name: 'list articles', callers: ['editor'], flow: 'articles' },
      { name: 'publish', callers: ['editor'], flow: 'articles' },
      { name: 'feed', callers: ['World'], flow: 'reading' },
      { name: 'other', callers: undefined, flow: undefined },
    ]);
  });

  it('names a table and a path of several words, takes a path as it is, and leaves endpoints out', () => {
    const rate = expandResource({ name: 'tax rate', service: 'shop', database: 'main', fields: ['name:STRING'], without: ['delete', 'update'] });
    expect(rate.tables[0]).toMatchObject({ name: 'tax_rates', database: 'main' });
    expect(rate.endpoints.map((endpoint) => `${endpoint.service} ${endpoint.method} ${endpoint.path} ${endpoint.response}`)).toEqual(['shop POST /tax-rates 201 TaxRate', 'shop GET /tax-rates 200 TaxRate[]', 'shop GET /tax-rates/:id 200 TaxRate']);
    expect(rate['data-types'].map((type) => type.name)).toEqual(['TaxRateInput', 'TaxRate']);
    expect(expandResource({ name: 'category', fields: ['name:STRING'] }).tables[0]!.name).toBe('categories');
    expect(expandResource({ name: 'branch', fields: ['name:STRING'] }).endpoints[0]!.path).toBe('/branches');
    expect(expandResource({ name: 'news', path: '/news', fields: ['name:STRING'] }).tables[0]!.name).toBe('news');
  });

  it('keeps null apart from absent, and stores a date-time as one', () => {
    const entry = { name: 'loan', fields: ['until:STRING nullable format=date', 'at:STRING format=date-time readonly default=now()', { note: 'STRING? nullable' }] };
    expect(expandResource(entry).tables[0]!.columns).toEqual(['id:uuid pk', 'until:text?', 'at:timestamptz default=now()', 'note:text?']);
    expect(fieldsOf(entry, 'LoanInput')).toEqual(['until:STRING nullable format=date', 'note:STRING? nullable']);
    expect(fieldsOf(entry, 'LoanUpdate')).toEqual(['until:STRING? nullable format=date', 'note:STRING? nullable']);
  });

  it('reads a question mark that stands alone, now, and the column name of a time (benchmark)', () => {
    const entry = { name: 'note', fields: ['made:DATE readonly default=now', 'archived:DATE readonly ?', 'seen:timestamptz?', 'code:STRING ? pattern=^a ?$'] };
    expect(expandResource(entry).tables[0]!.columns).toEqual(['id:uuid pk', 'made:timestamptz default=now', 'archived:timestamptz?', 'seen:timestamptz?', 'code:text?']);
    expect(fieldsOf(entry, 'NoteInput')).toEqual(['seen:timestamptz?', 'code:STRING? pattern=^a ?$']);
    expect(() => expandResource({ name: 'note', fields: ['made:DATE readonly'] })).toThrow(expect.objectContaining({ hint: expect.stringContaining("'made:DATE readonly default=now()'") }));
  });

  it('has no update when every field is fixed', () => {
    expect(expandResource({ name: 'log', fields: ['text:STRING fixed'] }).endpoints.map((endpoint) => endpoint.method)).toEqual(['POST', 'GET', 'GET', 'DELETE']);
  });

  it('refuses what it would have to guess or drop', () => {
    const of = (extra: Record<string, unknown>) => () => expandResource({ name: 'article', fields: ['title:STRING'], ...extra });
    expect(of({ name: 'categories' })).toThrow('write the name in the singular, such as category');
    expect(of({ patch: false })).toThrow('unknown key patch');
    expect(of({ without: ['patch'] })).toThrow('without names patch');
    expect(of({ list: 'pages' })).toThrow('list is pages');
    expect(of({ fields: [] })).toThrow('has no fields');
    expect(of({ fields: ['id:STRING'] })).toThrow('id is there by itself');
    expect(of({ fields: ['a:STRING', 'a:STRING'] })).toThrow('two fields are named a');
    expect(of({ fields: ['tags:STRING[]'] })).toThrow('a list is no column');
    expect(of({ fields: ['state:STRING readonly'] })).toThrow('needs a value when the row is made');
    expect(of({ fields: ['a:STRING on-delete=cascade'] })).toThrow('on-delete needs ref');
    expect(of({ fields: ['a:STRING computed unique'] })).toThrow('has no column');
    expect(of({ unique: ['name'] })).toThrow('unique names name');
  });
});

describe('the resources of a file', () => {
  it('gives way to an entry the file has itself, by name or by method and path', () => {
    const model = expandResources('m.yaml', {
      'resources': [{ name: 'article', fields: ['title:STRING'], list: 'array' }],
      dataTypes: [{ name: 'Article', fields: ['id:STRING'] }],
      endpoints: [{ name: 'search', path: '/articles', service: 'shop' }],
    });
    expect(model.resources).toBeUndefined();
    expect((model.dataTypes as { name: string }[]).map((type) => type.name)).toEqual(['ArticleInput', 'ArticleUpdate', 'Article']);
    expect((model.endpoints as { name: string }[]).map((endpoint) => endpoint.name)).toEqual(['create article', 'get article', 'update article', 'delete article', 'search']);
  });

  it('names the file and the resource in a refusal', () => {
    expect(() => expandResources('m.yaml', { resources: [{ name: 'a', fields: [] }] })).toThrow('m.yaml: resources a: the resource has no fields');
    expect(() => expandResources('m.yaml', { resources: [{}] })).toThrow('m.yaml: entry 1 of resources has no name');
    expect(() => expandResources('m.yaml', { resources: {} })).toThrow('m.yaml: resources must be a list');
  });
});
