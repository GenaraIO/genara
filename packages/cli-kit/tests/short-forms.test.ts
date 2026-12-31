import { describe, expect, it } from 'bun:test';
import { expandEndpoint, expandEnum, expandField, expandResponse, expandShortForms, expandTable, joinPair, withoutRefs } from '../src/short-forms';

const field = { isRequired: true, isArray: false };

// What the API clears because the line does not name it.
const unsaid = { isNullable: false, constraints: null, enumId: null };

describe('a field in short', () => {
  it('reads name:TYPE, [] for a list and ? for an optional field', () => {
    expect(expandField('item:STRING')).toEqual({ name: 'item', type: 'STRING', ...field, ...unsaid });
    expect(expandField('tags:STRING[]?')).toEqual({ name: 'tags', type: 'STRING', isRequired: false, isArray: true, ...unsaid });
    expect(expandField('pet?:Pet')).toEqual({ name: 'pet', type: 'Pet', isRequired: false, isArray: false, ...unsaid });
  });

  it('clears what a line leaves out, which the API would keep (benchmark: an enum stayed on a field made a text)', () => {
    expect(expandField('kind:STRING')).toMatchObject({ isNullable: false, constraints: null, enumId: null });
    expect(expandField({ name: 'kind', type: 'STRING' })).not.toHaveProperty('enumId');
  });

  it('reads rules, min and max by the type, and a pattern to the end of the line', () => {
    expect(expandField('title:STRING min=1 max=100')).toMatchObject({ constraints: { minLength: 1, maxLength: 100 } });
    expect(expandField('copies:INTEGER min=1')).toMatchObject({ constraints: { minimum: 1 } });
    expect(expandField('tags:STRING[] max=3')).toMatchObject({ constraints: { maxItems: 3 } });
    expect(expandField('email:STRING email')).toMatchObject({ constraints: { format: 'email' } });
    expect(expandField('at:STRING format=datetime')).toMatchObject({ constraints: { format: 'date-time' } });
    expect(expandField('at:STRING datetime')).toMatchObject({ constraints: { format: 'date-time' } });
    expect(expandField({ name: 'link', type: 'STRING', constraints: { format: 'uri' } })).toMatchObject({ constraints: { format: 'url' } });
    expect(expandField('code:STRING? nullable pattern=^a b$')).toEqual({ name: 'code', type: 'STRING', isRequired: false, isArray: false, isNullable: true, constraints: { pattern: '^a b$' }, enumId: null });
  });

  it('refuses a rule behind a pattern, which would vanish in it (benchmark: unique was lost)', () => {
    for (const rule of ['unique', 'min=1 unique', 'max=9', 'nullable', 'default=x', 'readonly', 'on-delete=cascade'])
      expect(() => expandField(`code:STRING pattern=^[A-Z]+$ ${rule}`)).toThrow(/behind pattern= would be part of the pattern/);
    for (const pattern of ['^a b$', '^a ?$', '^(min|max) x$', '^unique code$', '^x unique code$'])
      expect(expandField(`code:STRING pattern=${pattern}`)).toMatchObject({ constraints: { pattern } });
  });

  it('gives an object its defaults and reads its constraints alike (benchmark: isArray was asked for)', () => {
    expect(expandField({ name: 'title', type: 'STRING' })).toEqual({ name: 'title', type: 'STRING', ...field });
    expect(expandField({ name: 'n', type: 'INTEGER', constraints: { min: 1 } })).toMatchObject({ constraints: { minimum: 1 } });
  });

  it('knows other words for the built-in types, but not a data type called Text (benchmark: INT32)', () => {
    expect(expandField('a:INT32')).toMatchObject({ type: 'INTEGER' });
    expect(expandField('a:number')).toMatchObject({ type: 'DOUBLE' });
    expect(expandField('a:Text')).toMatchObject({ type: 'Text' });
  });

  it('refuses an unknown rule instead of dropping it, and a rule with a wrong value', () => {
    expect(() => expandField('a:STRING foo=1')).toThrow('"foo" is no rule');
    expect(() => expandField({ name: 'a', type: 'STRING', constraints: { length: 3 } })).toThrow('"length" is no rule');
    expect(() => expandField('a:STRING min=x')).toThrow('field a: minLength');
    expect(() => expandField('just words')).toThrow('neither name:TYPE nor an object');
  });
});

describe('a table in short', () => {
  const books = { id: 't-books', name: 'books', columns: [{ id: 'c1', name: 'id', primaryKey: true }, { id: 'c2', name: 'isbn' }] };

  it('makes one index of a unique column that is listed as a unique index as well', () => {
    const listed = (indexes: unknown[]) => expandTable({ name: 'members', columns: ['id:uuid pk', 'email:text unique'], indexes }, []).indexes;
    const email = { unique: true, columns: [{ columnId: 'email' }] };
    expect(listed([{ unique: true, columns: ['email'] }])).toEqual([email]);
    expect(listed([{ name: 'one_mail', unique: true, columns: ['email'] }])).toEqual([{ name: 'one_mail', ...email }]);
    expect(listed([{ columns: ['email'] }])).toEqual([{ ...email, unique: false }, email]);
    expect(listed([{ unique: true, columns: ['email', 'id'] }])).toEqual([{ unique: true, columns: [{ columnId: 'email' }, { columnId: 'id' }] }, email]);
  });

  it('refuses a key an index or a foreign key does not have, instead of dropping it', () => {
    const table = (rest: Record<string, unknown>) => () => expandTable({ name: 'loans', columns: ['id:uuid pk', 'state:text', 'book_id:uuid'], ...rest }, [books]);
    expect(table({ indexes: [{ unique: true, columns: ['state'], where: "state = 'open'" }] })).toThrow('an index: unknown key where');
    expect(table({ indexes: [{ unique: true, columns: [{ columnId: 'state', order: 'desc' }] }] })).toThrow('a column of an index: unknown key order');
    expect(table({ foreignKeys: [{ columnIds: ['book_id'], targetTableId: 'books', targetColumnIds: ['id'], onUpdate: 'Cascade' }] })).toThrow('a foreign key: unknown key onUpdate');
    expect(table({ indexes: [{ name: 'by_state', columns: [{ columnId: 'state', direction: 'desc' }] }] })).not.toThrow();
  });

  it('takes the name of a column as its id, ref as a foreign key and unique as an index', () => {
    expect(expandTable({ name: 'loans', columns: ['id:uuid pk', 'book_id:uuid ref=books', 'code:text? unique'] }, [books])).toEqual({
      name: 'loans',
      columns: [{ id: 'id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'book_id', name: 'book_id', type: 'uuid' }, { id: 'code', name: 'code', type: 'text', nullable: true }],
      foreignKeys: [{ columnIds: ['book_id'], targetTableId: 't-books', targetColumnIds: ['c1'] }],
      indexes: [{ unique: true, columns: [{ columnId: 'code' }] }],
    });
  });

  it('takes what happens on delete with the reference, and refuses it alone or unknown (benchmark)', () => {
    const keys = (columns: unknown[]) => (expandTable({ columns }, [books]).foreignKeys as { onDelete?: string }[]).map((key) => key.onDelete);
    expect(keys(['a:uuid ref=books on-delete=cascade', 'b:uuid? on-delete=set-null ref=books', 'c:uuid ref=books', { name: 'd', type: 'uuid', ref: 'books', onDelete: 'NO ACTION' }])).toEqual(['Cascade', 'SetNull', undefined, 'NoAction']);
    expect(() => keys(['a:uuid ref=books on-delete=drop'])).toThrow('on-delete=drop is unknown');
    expect(() => keys(['a:uuid on-delete=cascade'])).toThrow('on-delete needs ref=<table>');
    expect(withoutRefs({ columns: ['a:uuid? ref=books on-delete=cascade', { name: 'b', ref: 'books', onDelete: 'cascade' }] })).toEqual({ columns: ['a:uuid?', { name: 'b' }] });
  });

  it('keeps the ids of the stored columns, so a change is no new column', () => {
    expect(expandTable({ columns: ['id:uuid pk', 'isbn:text', 'title:text'] }, [books], books).columns).toEqual([
      { id: 'c1', name: 'id', type: 'uuid', primaryKey: true },
      { id: 'c2', name: 'isbn', type: 'text' },
      { id: 'title', name: 'title', type: 'text' },
    ]);
  });

  it('takes names in foreign keys and indexes written as JSON', () => {
    const body = { columns: [{ id: 'a', name: 'book', type: 'text' }], foreignKeys: [{ columnIds: ['book'], targetTableId: 'books', targetColumnIds: ['isbn'] }], indexes: [{ columns: ['book'] }] };
    expect(expandTable(body, [books])).toMatchObject({ foreignKeys: [{ columnIds: ['a'], targetTableId: 't-books', targetColumnIds: ['c2'] }], indexes: [{ unique: false, columns: [{ columnId: 'a' }] }] });
  });

  it('quotes a bare word as the default of a text column, and leaves SQL alone', () => {
    const defaults = (columns: unknown[]) => (expandTable({ columns }, []).columns as { default?: string }[]).map((column) => column.default);
    expect(defaults(['a:text default=open', "b:text default='x'", 'c:timestamptz default=now()', 'g:timestamptz default=now', 'd:integer default=0', 'e:boolean default=false', 'f:text? default=NULL'])).toEqual(["'open'", "'x'", 'now()', 'now()', '0', 'false', 'NULL']);
    expect(defaults([{ name: 'a', type: 'integer', default: 3 }])).toEqual(['3']);
    // Two agents wrote it, one ended with the word 'unset' (benchmark).
    expect(defaults(['a:text default=', "b:text default=''", 'c:text default=""', { name: 'd', type: 'text', default: '' }])).toEqual(["''", "''", "''", "''"]);
    expect(() => defaults(['a:integer default='])).toThrow(/an empty default fits a text only/);
  });

  it('names the spelling a camelCase column needs, every one at once (benchmark)', () => {
    expect(() => expandTable({ columns: ['bookId:uuid', 'loanedAt:text'] }, [])).toThrow('book_id instead of bookId, loaned_at instead of loanedAt');
  });

  it('takes camelCase columns as they are for a stored table that has them', () => {
    const own = { id: 't1', name: 'UserProfile', columns: [{ id: 'c1', name: 'userId' }, { id: 'c2', name: 'createdAt' }] };
    const read = (columns: string[]) => (expandTable({ columns }, [], own).columns as { id: string; name: string }[]).map(({ id, name }) => `${id} ${name}`);
    expect(read(['userId:uuid pk', 'createdAt:timestamptz', 'avatarUrl:text'])).toEqual(['c1 userId', 'c2 createdAt', 'avatarUrl avatarUrl']);
    expect(read(['userId:uuid pk', 'madeAt:timestamptz from=createdAt'])).toEqual(['c1 userId', 'c2 madeAt']);
  });

  it('refuses an unknown type, an unknown rule, an unknown key and a missing table', () => {
    expect(() => expandTable({ columns: ['a:blob'] }, [])).toThrow('column a: unknown type "blob"');
    expect(() => expandTable({ columns: ['a:text index'] }, [])).toThrow('"index" is no rule of a column');
    expect(() => expandTable({ columns: [{ name: 'a', type: 'text', notNull: true }] }, [])).toThrow('notNull is no field of a column');
    expect(() => expandTable({ columns: ['a:uuid ref=nope'] }, [books])).toThrow('no table nope to refer to');
    // Of many tables the hint names only the ones that look like the wanted one.
    const many = Array.from({ length: 20 }, (_, index) => ({ ...books, id: `t${index}`, name: index === 0 ? 'equipment' : `other${index}` }));
    const readHint = (key: string): string | undefined => {
      try {
        expandTable({ columns: [`a:uuid ref=${key}`] }, many);
        return undefined;
      } catch (error) {
        return (error as { hint?: string }).hint;
      }
    };
    expect(readHint('equipments')).toBe('Alike: equipment. Create equipments first.');
    expect(readHint('nope')).toBe('None of the 20 tables is named like it. Create nope first.');
  });
});

describe('a column under a new name', () => {
  const stored = { id: 't1', name: 'loans', columns: [{ id: 'id', name: 'id' }, { id: 'due_at', name: 'due_at' }] };
  const ids = (columns: string[], own: typeof stored | undefined, pulled?: typeof stored) => (expandTable({ columns: ['id:uuid pk', ...columns] }, [], own, pulled).columns as { id: string; name: string }[]).slice(1).map(({ id, name }) => `${id} ${name}`);
  const renamed = { ...stored, columns: [stored.columns[0]!, { id: 'due_at', name: 'due_date' }] };
  const replaced = { ...stored, columns: [stored.columns[0]!, { id: 'due_date', name: 'due_date' }] };

  it('keeps the id of the old one, which keeps its rows, in either spelling', () => {
    expect(ids(['due_date:timestamptz from=due_at'], stored)).toEqual(['due_at due_date']);
    expect(ids(['due_date:timestamptz from=dueAt'], stored)).toEqual(['due_at due_date']);
    expect(ids(['due_date:timestamptz'], stored)).toEqual(['due_date due_date']);
  });

  it('says nothing more once it is done, or where the old one never was', () => {
    expect(ids(['due_date:timestamptz from=due_at'], renamed, stored)).toEqual(['due_at due_date']);
    expect(ids(['due_date:timestamptz from=due_at'], undefined)).toEqual(['due_date due_date']);
    // Pulled as a new column: its rows are its own by now.
    expect(ids(['due_date:timestamptz from=due_at'], replaced, replaced)).toEqual(['due_date due_date']);
  });

  it('finds the old one in the last pull when an apply without from= dropped it', () => {
    expect(ids(['due_date:timestamptz from=due_at'], replaced, stored)).toEqual(['due_at due_date']);
  });

  it('gives a later column of the old name an id of its own', () => {
    const body = expandTable({ columns: ['id:uuid pk', 'due_date:timestamptz from=due_at', 'due_at:text unique'] }, [], renamed, renamed);
    expect(body).toMatchObject({ columns: [{}, { id: 'due_at', name: 'due_date' }, { id: 'due_at_2', name: 'due_at' }], indexes: [{ columns: [{ columnId: 'due_at_2' }] }] });
  });

  it('refuses the old name beside the new one, and two new names for one', () => {
    expect(() => ids(['due_at:timestamptz', 'due_date:timestamptz from=due_at'], stored)).toThrow('column due_date: from=due_at, but loans still lists due_at');
    expect(() => ids(['a:timestamptz from=due_at', 'b:timestamptz from=due_at'], stored)).toThrow('two columns of loans come from the same one');
  });
});

describe('an enum in short', () => {
  it('takes its values, whose names they are, and tells numbers from texts', () => {
    expect(expandEnum({ name: 'Color', values: ['red', 'green'] })).toEqual({ name: 'Color', kind: 'string', members: [{ name: 'red', value: 'red' }, { name: 'green', value: 'green' }] });
    expect(expandEnum({ name: 'Size', members: [1, 2] })).toMatchObject({ kind: 'number', members: [{ name: '1', value: 1 }, { name: '2', value: 2 }] });
    const stored = { name: 'Color', kind: 'string', members: [{ name: 'Red', value: 'r' }] };
    expect(expandEnum(stored)).toEqual(stored);
  });
});

describe('an endpoint in short', () => {
  it('reads an answer as status and data type', () => {
    expect(expandResponse('201 Book')).toEqual({ httpStatusCode: 201, dataTypeId: 'Book', isArray: false });
    expect(expandResponse('200 Book[]')).toEqual({ httpStatusCode: 200, dataTypeId: 'Book', isArray: true });
    expect(expandResponse('Book')).toEqual({ httpStatusCode: 200, dataTypeId: 'Book', isArray: false });
    expect(expandResponse(204)).toEqual({ httpStatusCode: 204 });
    expect(() => expandResponse('ok then')).toThrow('is no status with a data type');
  });

  it('reads body, params, query and the answers, also as a map of statuses', () => {
    expect(expandEndpoint({ name: 'a', body: 'In', params: 'Id', responses: { 201: 'Book', 404: null } })).toEqual({
      name: 'a', bodyDatatypeId: 'In', pathParamDatatypeId: 'Id', responseDataTypes: [{ httpStatusCode: 201, dataTypeId: 'Book', isArray: false }, { httpStatusCode: 404 }],
    });
  });

  it('reads an empty body as none, and says where fields go', () => {
    expect(expandEndpoint({ name: 'a', body: {} })).toEqual({ name: 'a', bodyDatatypeId: null });
    expect(() => expandEndpoint({ name: 'a', body: { title: 'STRING' } })).toThrow('body holds fields, but takes the name of a data type');
  });
});

describe('the request of a write', () => {
  it('leaves an empty body out of a new endpoint and clears the one of an endpoint that is there', async () => {
    const path = '/project-service/p/services/s/endpoints';
    const read = async (method: string, at: string) => (await expandShortForms({ method, path: at, body: { name: 'a', body: {} } as unknown }, async () => [])).body;
    expect(await read('POST', path)).toEqual({ name: 'a' });
    expect(await read('PATCH', `${path}/e`)).toEqual({ name: 'a', bodyDatatypeId: null });
  });

  it('lists the tables only when the table refers to one', async () => {
    const asked: string[] = [];
    const list = async (path: string) => (asked.push(path), [{ id: 't1', name: 'books', columns: [{ id: 'id', name: 'id', primaryKey: true }] }]);
    await expandShortForms({ method: 'POST', path: '/project-service/p/tables', body: { columns: ['id:uuid pk'] } }, list);
    expect(asked).toEqual([]);
    await expandShortForms({ method: 'POST', path: '/project-service/p/tables', body: { columns: ['id:uuid pk ref=books'] } }, list);
    expect(asked).toEqual(['/project-service/p/tables']);
  });

  it('leaves every other request as it is', async () => {
    const request = { method: 'POST', path: '/project-service/p/services', body: { name: 'a', response: 'x' } };
    expect(await expandShortForms(request, async () => [])).toBe(request);
  });
});

describe('joinPair', () => {
  it('reads the pair YAML makes of a line with a space after the colon', () => {
    expect(joinPair({ title: 'STRING min=1' })).toBe('title:STRING min=1');
    expect(joinPair({ state: 'ArticleState' })).toBe('state:ArticleState');
    expect(joinPair({ id: 'uuid pk' })).toBe('id:uuid pk');
    expect(joinPair({ name: 'STRING' })).toBe('name:STRING');
  });

  it('leaves the long form and a name without a type to the check', () => {
    for (const value of ['title:STRING', { name: 'title' }, { name: 'title', type: 'STRING' }, { tags: ['a'] }, null]) expect(joinPair(value)).toEqual(value);
  });
});
