import { describe, expect, it } from 'bun:test';
import { parseManifestV2, resolveDataType, resolveServiceEndpoints, type PluginContext } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { actor, assertDeterministic, connectionsOf, ep, runStack, stubSpec, withDatabase, workloadsOf, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import sqliteManifestJson from '@genara/sqlite/plugin.json';
import sqliteModule from '@genara/sqlite/src/apply';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { planMethod, type StandardMethod } from '../src/standard/plan';
import { describeCreates, shortenEndpoints } from '../src/standard/apply-standard';
import { writeStandardMethods } from '../src/standard/render';
import { sortIds } from '../src/standard/apply-standard';

type Spec = PluginContext['specData'];
type Column = { name: string; type: string; nullable?: boolean; default?: string; primaryKey?: boolean };

const uuid: Column = { name: 'id', type: 'uuid', primaryKey: true };
const table = (name: string, columns: Column[], foreignKeys: unknown[] = []) => ({ databaseId: 'db', name, columns: columns.map((column) => ({ id: `${name}-${column.name}`, ...column })), foreignKeys });

/** Types as `name:TYPE`, ? for optional, ! for nullable, [] for a list; endpoints as `METHOD path body>status answer`. */
function buildSpec(types: Record<string, string[]>, endpoints: { method: string; path: string; body?: string; query?: string; answer?: string }[], tables: unknown[]): Spec {
  const names = ['STRING', 'INTEGER', 'DOUBLE', 'BOOLEAN', 'DATE'];
  const fields = Object.entries(types).flatMap(([parentDataTypeId, list]) =>
    list.map((line, index) => {
      const [name, type] = line.split(':') as [string, string];
      return [`${parentDataTypeId}-${index}`, { name, parentDataTypeId, dataTypeId: type.replace(/[?![\]]/g, ''), isRequired: !type.includes('?'), isNullable: type.includes('!'), isArray: type.includes('[]') }];
    }),
  );
  return {
    services: { s: { id: 's', name: 'shop' } },
    dataTypes: Object.fromEntries([...names.map((name) => [name, { name, isPredefined: true }]), ...Object.keys(types).map((name) => [name, { name }])]),
    fields: Object.fromEntries(fields),
    tables: Object.fromEntries((tables as { name: string }[]).map((each) => [each.name, each])),
    endpoints: Object.fromEntries(endpoints.map(({ method, path, body, query }, index) => [`e${index}`, { name: `e${index}`, method, path, serviceId: 's', bodyDatatypeId: body, queryParamDatatypeId: query }])),
    endpointResponseDataTypeAssociations: Object.fromEntries(endpoints.map(({ answer }, index) => [`r${index}`, { endpointId: `e${index}`, httpStatusCode: 200, dataTypeId: answer?.replace('[]', ''), isArray: answer?.endsWith('[]') }])),
  } as unknown as Spec;
}

const plan = (spec: Spec): (StandardMethod | undefined)[] => resolveServiceEndpoints(spec, 's').map((endpoint) => planMethod(spec, ['db'], endpoint, (id) => resolveDataType(spec, id)));
const kinds = (spec: Spec): (string | undefined)[] => plan(spec).map((method) => method?.kind);

const articles = table('articles', [uuid, { name: 'title', type: 'text' }, { name: 'author_id', type: 'uuid' }, { name: 'due', type: 'date', nullable: true }, { name: 'state', type: 'text', default: "'draft'" }], [{ columnIds: ['articles-author_id'], targetTableId: 'authors', targetColumnIds: ['authors-id'] }]);
const authors = table('authors', [uuid, { name: 'name', type: 'text' }]);
const types = {
  Input: ['title:STRING', 'authorId:STRING', 'due:STRING?!'],
  Update: ['title:STRING?', 'due:STRING?!'],
  Filter: ['limit:INTEGER?', 'offset:INTEGER?', 'authorId:STRING?'],
  Article: ['id:STRING', 'title:STRING', 'authorId:STRING', 'due:STRING!', 'state:STRING'],
  Page: ['items:Article[]', 'total:INTEGER'],
  Counted: ['id:STRING', 'title:STRING', 'comments:INTEGER'],
  Search: ['q:STRING?'],
  Lines: ['title:STRING', 'authorId:STRING', 'lines:STRING[]'],
  NoTitle: ['authorId:STRING'],
};
const standard = [
  { method: 'POST', path: '/articles', body: 'Input', answer: 'Article' },
  { method: 'GET', path: '/articles', query: 'Filter', answer: 'Page' },
  { method: 'GET', path: '/articles/:id', answer: 'Article' },
  { method: 'PATCH', path: '/articles/:id', body: 'Update', answer: 'Article' },
  { method: 'DELETE', path: '/articles/:id' },
];

describe('the plan of a standard method', () => {
  it('finds create, list, get, update and delete by method, path and table', () => {
    expect(kinds(buildSpec(types, standard, [articles, authors]))).toEqual(['create', 'list', 'get', 'update', 'delete']);
  });

  it('leaves alone what the model does not fully say', () => {
    const open = [
      { method: 'POST', path: '/articles/:id/publish', answer: 'Article' },
      { method: 'GET', path: '/authors/:id/articles', answer: 'Article[]' },
      { method: 'GET', path: '/articles', query: 'Search', answer: 'Article[]' },
      { method: 'POST', path: '/articles', body: 'Lines', answer: 'Article' },
      { method: 'POST', path: '/articles', body: 'NoTitle', answer: 'Article' },
      { method: 'POST', path: '/articles', body: 'Input' },
      { method: 'PUT', path: '/articles/:id', body: 'Update', answer: 'Article' },
      { method: 'GET', path: '/reports', answer: 'Article[]' },
      { method: 'DELETE', path: '/articles' },
    ];
    expect(kinds(buildSpec(types, open, [articles, authors]))).toEqual(open.map(() => undefined));
  });

  it('needs a key of its own that a path can hold', () => {
    expect(kinds(buildSpec(types, standard, [{ ...articles, columns: articles.columns.map((column) => (column.name === 'id' ? { ...column, type: 'integer' } : column)) }, authors]))).toEqual(standard.map(() => undefined));
    // Nothing makes a text key, so the row cannot be created; the rest works.
    expect(kinds(buildSpec(types, standard, [{ ...articles, columns: articles.columns.map((column) => (column.name === 'id' ? { ...column, type: 'text' } : column)) }, authors]))).toEqual([undefined, 'list', 'get', 'update', 'delete']);
  });

  it('reads a page and its filters, sorts by created_at where there is one, and computes what is no column', () => {
    const [list] = plan(buildSpec(types, [standard[1]!], [{ ...articles, columns: [...articles.columns, { id: 'c', name: 'created_at', type: 'timestamptz', default: 'now()' }] }, authors]));
    expect(list).toMatchObject({ kind: 'list', isPage: true, hasLimit: true, hasOffset: true, order: ['created_at', 'id'], filters: [{ field: 'authorId', column: 'author_id' }] });
    const [get] = plan(buildSpec(types, [{ method: 'GET', path: '/articles/:id', answer: 'Counted' }], [articles]));
    expect(get).toMatchObject({ kind: 'get', answer: { type: 'Counted', computed: ['comments'] } });
  });

  it('checks a reference only where the client can: in the same database, by the key', () => {
    const [here] = plan(buildSpec(types, [standard[0]!], [articles, authors]));
    expect(here).toMatchObject({ references: [{ field: 'authorId', table: 'authors', column: 'id' }] });
    const [there] = plan(buildSpec(types, [standard[0]!], [articles, { ...authors, databaseId: 'other' }]));
    expect(there).toMatchObject({ kind: 'create', references: [] });
  });
});

const CLASS = `import { Injectable } from '@nestjs/common';
import type { Article } from '../dto/article.dto';
import type { Input } from '../dto/input.dto';

@Injectable()
export class ArticlesService {
  constructor(private readonly db: DbService) {}

  async createArticle(body: Input): Promise<Article> {}

  async getArticle(articleId: string): Promise<Article> {}

  async publishArticle(id: string): Promise<Article> {}
}
`;
const NAMES: Record<string, string> = { 'POST articles': 'createArticle', 'GET articles id': 'getArticle' };
const nameOf = ({ endpoint }: StandardMethod): string | undefined => NAMES[`${endpoint.method} ${endpoint.path.map((segment) => Object.values(segment)[0]).join(' ')}`];
const write = (source: string, spec: Spec) => writeStandardMethods(source, plan(spec).filter((method) => method !== undefined), { field: 'db', models: '../prisma/models' }, nameOf);

describe('the code of the standard methods', () => {
  const spec = buildSpec(types, standard, [articles, authors]);

  it('fills the methods it knows and names the others', () => {
    const { source, written, open } = write(CLASS, spec);
    expect(written).toEqual([{ name: 'createArticle', kind: 'create' }, { name: 'getArticle', kind: 'get' }]);
    expect(open).toEqual(['publishArticle']);
    expect(source).toContain("import { Injectable, NotFoundException } from '@nestjs/common';");
    expect(source).toContain("import type { ArticlesModel } from '../../prisma/models';");
    expect(source).toContain('    await this.checkArticleReferences(body);\n    const row = await this.db.articles.create({ data: fromInput(body) });\n    return toArticle(row);');
    // The columns stand apart from the query, so a new field merges into a create that was edited.
    expect(source).toContain('function fromInput(body: Input) {\n  return {\n    title: body.title,\n    author_id: body.authorId,\n    due: body.due && new Date(body.due),\n  };\n}');
    // The name of the parameter is the one of the class.
    expect(source).toContain('findUnique({ where: { id: articleId } })');
    expect(source).toContain('    due: row.due?.toISOString().slice(0, 10) ?? null,\n');
    expect(source).toContain('`authorId: ${body.authorId} does not exist`');
    expect(source.endsWith('}\n')).toBe(true);
  });

  it('takes the place of the calls in a method, and names them', () => {
    const calls = '{\n    await this.checkStock();\n    await this.kafka.sendArticleCreated({ id: body.title });\n  }';
    const source = CLASS.replace('(body: Input): Promise<Article> {}', () => `(body: Input): Promise<Article> ${calls}`).replace('(id: string): Promise<Article> {}', () => `(id: string): Promise<Article> ${calls}`);
    const outcome = write(source, spec);
    expect(outcome.written).toEqual([{ name: 'createArticle', kind: 'create', calls: ['checkStock', 'kafka.sendArticleCreated'] }, { name: 'getArticle', kind: 'get' }]);
    expect(outcome.open).toEqual(['publishArticle']);
    expect(outcome.source.split('sendArticleCreated')).toHaveLength(2);
    expect(outcome.source).toContain('const row = await this.db.articles.create({ data: fromInput(body) });');
  });

  it('leaves a method alone that does more than its calls', () => {
    const own = '{\n    await this.checkStock();\n    return this.build(body);\n  }';
    const { source, written } = write(CLASS.replace('(body: Input): Promise<Article> {}', () => `(body: Input): Promise<Article> ${own}`), spec);
    expect(written.map(({ name }) => name)).toEqual(['getArticle']);
    expect(source).toContain(own);
  });

  it('writes nothing into a class whose methods are written', () => {
    const { source } = write(CLASS, spec);
    expect(write(source, spec)).toEqual({ source, written: [], open: ['publishArticle'] });
  });

  it('leaves a place for a value that is no column', () => {
    const { source, open } = write(CLASS, buildSpec(types, [{ method: 'GET', path: '/articles/:id', answer: 'Counted' }], [articles]));
    expect(open).toEqual(['createArticle', 'publishArticle', 'computeCounted']);
    expect(source).toContain('...(await this.computeCounted(row)),');
    expect(source).toContain("Promise<Pick<Counted, 'comments'>> {}");
  });

  it('makes ids that sort by creation, and leaves other keys alone', () => {
    expect(sortIds('  id String @id @default(uuid()) @db.Uuid\n  ref String @default(uuid())')).toBe('  id String @id @default(uuid(7)) @db.Uuid\n  ref String @default(uuid())');
  });
});

describe('the endpoints in the README', () => {
  const section = '## Endpoints\n\n`src/a/a.service.ts`\n\n- `POST /a`: `createA(body: A)` answers 201\n- `POST /a/:id/go`: `goA(id: string)` answers 200\n\n`src/b/b.service.ts`\n\n- `GET /b`: `listBs()` answers 200\n\n`src/c/c.service.ts`\n\n- `GET /c`: `reportC()` answers 200\n';

  it('names one by one only what is still to be written', () => {
    const outcomes = [
      { path: 'src/a/a.service.ts', written: [{ name: 'createA', kind: 'create' as const }], open: ['goA', 'computeA'] },
      { path: 'src/b/b.service.ts', written: [{ name: 'listBs', kind: 'list' as const }], open: [] },
      { path: 'src/c/c.service.ts', written: [], open: ['reportC'] },
    ];
    expect(shortenEndpoints(section, outcomes)).toBe(
      '## Endpoints\n\n`src/a/a.service.ts`: create is written\n\n- `POST /a/:id/go`: `goA(id: string)` answers 200\n- `computeA(row)`: what the answer holds and the row does not\n\n`src/c/c.service.ts`\n\n- `GET /c`: `reportC()` answers 200\n\nComplete, every endpoint is written: `src/b/b.service.ts`\n',
    );
  });
});

describe('the fields of a create in the README', () => {
  const describePosts = (body: string): string => describeCreates(plan(buildSpec({ ...types, Loose: ['title:STRING?'] }, [{ method: 'POST', path: '/articles', body, answer: 'Article' }, { method: 'GET', path: '/articles/:id', answer: 'Article' }], [table('articles', [uuid, { name: 'title', type: 'text', nullable: true }, { name: 'author_id', type: 'uuid', nullable: true }, { name: 'due', type: 'date', nullable: true }, { name: 'state', type: 'text', default: "'draft'" }])])).flatMap((method) => method ?? []));

  it('names what a caller has to send, not what may be left out', () => {
    expect(describePosts('Input').trimEnd().split('\n').at(-1)).toBe('- `POST /articles`: `title`, `authorId`');
  });

  it('is left out when every field may be', () => {
    expect(describePosts('Loose')).toBe('');
  });
});

describe('genara/prisma beside genara/nestjs', () => {
  const at = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
  const base = withDatabase(MINI_SPEC, 'svc-api', 'billing-api');
  const customers = { id: 'tb-customers', databaseId: 'db-billing-api', ...at, name: 'customers', columns: [{ id: 'id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'display_name', name: 'display_name', type: 'text' }, { id: 'active', name: 'active', type: 'boolean' }], foreignKeys: [], indexes: [] };
  const endpoint = (id: string, method: string, path: string, more = {}) => [id, { ...at, id, name: id, method, path, serviceId: 'svc-api', ...more }];
  const buildInput = (options: Record<string, unknown> = {}): StackInput => {
    const plugins = [
      { id: 'genara/nestjs', version: '0.15.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] },
      { id: 'genara/sqlite', version: '0.6.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] },
      { id: 'genara/prisma', version: '4.27.0', enabled: true, configuration: { options, rules: {} }, serviceIds: [] },
    ];
    const answer = (id: string, endpointId: string, httpStatusCode: number, dataTypeId?: string) => [id, { ...at, id, endpointId, httpStatusCode, dataTypeId, isArray: false }];
    return {
      plugins: [[nestManifestJson, nestModule], [sqliteManifestJson, sqliteModule], [manifestJson, module]].map(([raw, each], index) => {
        const parsed = parseManifestV2(raw);
        if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
        return { manifest: parsed.manifest, module: each, config: { options: plugins[index]!.configuration.options } };
      }) as StackInput['plugins'],
      services: [],
      spec: stubSpec(),
      specData: {
        ...base,
        plugins,
        tables: { ...base.tables, 'tb-customers': customers },
        fields: { ...base.fields, 'f-6': { ...at, id: 'f-6', name: 'id', parentDataTypeId: 'dt-answer', dataTypeId: 'dt-string', isRequired: true }, 'f-7': { ...at, id: 'f-7', name: 'displayName', parentDataTypeId: 'dt-answer', dataTypeId: 'dt-string', isRequired: true } },
        dataTypes: { ...base.dataTypes, 'dt-answer': { ...at, id: 'dt-answer', name: 'CustomerAnswer', isPredefined: false } },
        endpoints: Object.fromEntries([...Object.entries(base.endpoints), endpoint('create-customer', 'POST', '/customers', { bodyDatatypeId: 'dt-customer' }), endpoint('delete-customer', 'DELETE', '/customers/:id'), endpoint('ban-customer', 'POST', '/customers/:id/ban')]),
        endpointResponseDataTypeAssociations: Object.fromEntries([answer('a-1', 'create-customer', 201, 'dt-answer'), answer('a-2', 'delete-customer', 204)]),
      } as unknown as StackInput['specData'],
    };
  };
  const SERVICE = 'services/billing-api/src/customers/customers.service.ts';

  it('writes them into the classes of genara/nestjs, and the README and the log say which are left', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, buildInput());
    expect(result.errors).toEqual([]);
    const source = store.read(SERVICE)!;
    expect(source).toContain('const row = await this.billingApiPrisma.customers.create({ data: fromCustomer(body) });\n    return toCustomerAnswer(row);');
    expect(source).toContain('await this.billingApiPrisma.customers.delete({ where: { id } });');
    expect(source).toMatch(/async banCustomer\(id: string\): Promise<\w+> \{\}/);
    const readme = store.read('services/billing-api/README.md')!;
    expect(readme).toContain('`src/customers/customers.service.ts`: create, delete are written\n\n- `GET /customers/:id`: `getCustomer(');
    expect(readme).not.toContain('`createCustomer(');
    expect(readme).toContain(': `banCustomer(id: string)` answers 201');
    expect(readme).toContain("no field of the body's data type.\n\n- `POST /customers`: `displayName`");
    expect(readme.indexOf('## Written methods')).toBeLessThan(readme.indexOf('## Endpoints'));
    expect(Object.values(result.reports).flatMap((report) => report.log).some((line) => line.includes('services/billing-api/src: 2 standard methods are written'))).toBe(true);
    expect(store.read('services/billing-api/prisma/billing-api/schema.prisma')).toContain('@id @default(uuid(7))');
    await assertDeterministic(buildInput());
  });

  it('writes them where the model has calls too, and says which calls are not in them', async () => {
    const input = buildInput();
    input.specData = { ...input.specData, connections: { ...input.specData!.connections, ...connectionsOf([ep('create-customer'), ep('ban-customer')], [ep('delete-customer'), ep('ban-customer')], [ep('ban-customer'), ep('e-1')]) } } as never;
    const store = new MemoryStore();
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);
    const source = store.read(SERVICE)!;
    expect(source).not.toContain('this.banCustomer(');
    expect(source).toContain('await this.billingApiPrisma.customers.delete({ where: { id } });');
    expect(source).toContain('await this.invoices.listInvoices();');
    const readme = store.read('services/billing-api/README.md')!;
    expect(readme).toContain('- `createCustomer` in `src/customers/customers.service.ts`: `banCustomer`\n- `deleteCustomer` in');
    expect(readme).toContain('method until then, or one that only makes its calls.');
    expect(Object.values(result.reports).flatMap((report) => report.log).join('\n')).toContain('2 of them do not make the calls the model connects them with');
  });

  it('writes them for every service of a workload, each with the client of the databases it reaches', async () => {
    const input = buildInput();
    const spec = input.specData as unknown as Record<string, Record<string, Record<string, unknown>>>;
    spec.services = { ...spec.services, 'svc-other': { ...at, id: 'svc-other', name: 'other' } };
    // The same path in a second service, which reaches no database, and an endpoint nothing outside calls.
    spec.endpoints = { ...spec.endpoints, ...Object.fromEntries([endpoint('other-delete', 'DELETE', '/customers/:id', { serviceId: 'svc-other' })]) };
    spec.connections = { ...spec.connections, ...connectionsOf([actor('customer'), ep('create-customer')], [actor('customer'), ep('other-delete')]) };
    input.specData = { ...input.specData, workloads: workloadsOf([{ name: 'app', serviceIds: ['svc-api', 'svc-other'] }]) };
    const store = new MemoryStore();
    const result = await runStack(store, input);
    expect(result.errors).toEqual([]);
    const source = store.read('services/app/src/billing-api/customers/customers.service.ts')!;
    expect(source).toContain('constructor(private readonly billingApiPrisma: BillingApiPrismaService) {}');
    expect(source).toContain("from '../../billing-api.prisma.service'");
    expect(source).toContain("from '../../../prisma/billing-api/generated/prisma/models'");
    expect(source).toContain("import type { CustomerAnswer } from '../../dto/customer-answer.dto';");
    expect(source).toContain('this.billingApiPrisma.customers.create(');
    // Without a route it is found by its name.
    expect(source).toContain('await this.billingApiPrisma.customers.delete({ where: { id } });');
    expect(store.read('services/app/src/billing-api/customers/customers.controller.ts')).not.toContain('@Delete');
    const other = store.read('services/app/src/other/customers/customers.service.ts')!;
    expect(other).not.toContain('Prisma');
    expect(other).toMatch(/async otherDelete\(id: string\): Promise<\w+> \{\}/);
    expect(store.read('services/app/README.md')).toContain('- `POST /billing-api/customers`: `displayName`');
    await assertDeterministic(input);
  });

  it('writes them also where a project still holds the former option standardMethods switched off', async () => {
    const [store, former] = [new MemoryStore(), new MemoryStore()];
    await runStack(store, buildInput());
    expect((await runStack(former, buildInput({ standardMethods: false }))).errors).toEqual([]);
    expect(former.read(SERVICE)).toBe(store.read(SERVICE)!);
  });
});
