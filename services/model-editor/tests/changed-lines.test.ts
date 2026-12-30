import { describe, expect, it } from 'bun:test';
import type { TableRow } from '../../../packages/cli-kit/src/short-forms';
import type { ApplyChange } from '../src/apply';
import { compareWords, describeChanges, type ChangedRow } from '../src/changed-lines';
import { buildNames, type Entry } from '../src/lines';
import { formatChanges } from '../src/setup';

const names = buildNames({ 'data-types': [], enums: [{ id: 'e1', name: 'MemberKind' }], tables: [{ id: 't2', name: 'shops', columns: [{ id: 'id', name: 'id' }] }] });

/** The lines of one change of a stored entry. */
function describeOne(resource: string, name: string, before: Entry | undefined, after: Entry, pulled?: TableRow): string[] {
  const change: ApplyChange = { action: before ? 'update' : 'create', resource, name };
  describeChanges(new Map<ApplyChange, ChangedRow>([[change, { before, after }]]), names, () => pulled);
  return formatChanges([change]);
}

const table = (columns: Entry[], rest: Entry = {}): Entry => ({ id: 't1', name: 'loans', columns, indexes: [], foreignKeys: [], ...rest });
const column = (id: string, name = id, type = 'timestamptz'): Entry => ({ id, name, type });

describe('what an apply changed', () => {
  it('puts the old form of a word in front of the new one, and what only went first', () => {
    expect(compareWords(['a:STRING', 'b:INTEGER', 'body=In', '200 Order'], ['b:INTEGER? min=1', 'body=New', '200 Order', 'c:DATE'])).toEqual(['- a:STRING', '- b:INTEGER', '+ b:INTEGER? min=1', '- body=In', '+ body=New', '+ c:DATE']);
    // Several indexes of a table are not the old and new form of one.
    expect(compareWords(['unique=a,b'], ['unique=a,b', 'unique=c,d'])).toEqual(['+ unique=c,d']);
  });

  it('names the fields of a type, the columns of a table and the values of an enum', () => {
    const field = (name: string, rest: Entry = {}): Entry => ({ name, dataTypeId: 'STRING', isRequired: true, ...rest });
    expect(describeOne('data-types', 'Member', { id: 'd1', name: 'Member', fields: [field('title')] }, { id: 'd1', name: 'Member', fields: [field('title', { constraints: { maxLength: 200 } }), field('kind', { enumId: 'e1' })] })).toEqual([
      '  updated  type Member',
      '    - title:STRING',
      '    + title:STRING max=200',
      '    + kind:MemberKind',
    ]);
    expect(describeOne('enums', 'Color', undefined, { id: 'e2', name: 'Color', members: [{ value: 'red' }, { value: 'green' }] })).toEqual(['  created  enum Color red green']);
    const columns = [column('id', 'id', 'uuid'), column('email', 'email', 'text'), column('a'), column('b')];
    const wide = { columnIds: ['a', 'b'], targetTableId: 't2', targetColumnIds: ['x', 'y'] };
    expect(describeOne('tables', 'loans', table(columns, { indexes: [{ unique: true, columns: [{ columnId: 'email' }] }], foreignKeys: [wide] }), table(columns))).toEqual(['  updated  table loans', '    - reference of a, b', '    - email:text unique', '    + email:text']);
  });

  it('says that the rows of a renamed column stay, also when from= comes after the fact', () => {
    const line = ['  updated  table loans', '    due_at is now due_date, the rows stay'];
    expect(describeOne('tables', 'loans', table([column('due_at')]), table([column('due_at', 'due_date')]))).toEqual(line);
    expect(describeOne('tables', 'loans', table([column('due_date')]), table([column('due_at', 'due_date')]), { id: 't1', columns: [{ id: 'due_at', name: 'due_at' }] })).toEqual(line);
  });

  it('asks whether a column was renamed when its rows would go, and only then', () => {
    const pulled = { id: 't1', columns: [{ id: 'due_at', name: 'due_at' }] };
    const [before, after] = [table([column('due_at')]), table([column('due_date')])];
    const differences = ['  updated  table loans', '    - due_at:timestamptz', '    + due_date:timestamptz'];
    expect(describeOne('tables', 'loans', before, after, pulled)).toEqual([...differences, '    renamed? then its rows are lost: write from=due_at behind due_date and apply again']);
    // No pull has made the column yet, so no database holds rows in it.
    expect(describeOne('tables', 'loans', before, after)).toEqual(differences);
    expect(describeOne('tables', 'loans', before, table([column('note', 'note', 'text')]), pulled)).toHaveLength(3);
    expect(describeOne('tables', 'loans', before, table([column('a'), column('b')]), pulled)).toHaveLength(4);
  });
});
