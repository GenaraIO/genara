import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { matchIds } from '../src/kernel/match-ids';

const build = (prefix: string, rename: Record<string, string> = {}) => {
  const id = (key: string) => `${prefix}-${key}`;
  const name = (key: string) => rename[key] ?? key;
  return {
    name: 'p',
    slug: 'p',
    databases: { [id('main')]: { name: 'main' } },
    enums: { [id('Kind')]: { name: 'Kind' } },
    tables: {
      [id('users')]: { databaseId: id('main'), name: name('users'), columns: [{ id: id('users.id'), name: 'id' }, { id: id('users.kind'), name: name('users.kind'), enumId: id('Kind') }], foreignKeys: [] },
      [id('orders')]: {
        databaseId: id('main'),
        name: 'orders',
        columns: [{ id: id('orders.id'), name: 'id' }, { id: id('orders.user'), name: 'user' }],
        foreignKeys: [{ columnIds: [id('orders.user')], targetTableId: id('users'), targetColumnIds: [id('users.id')] }],
      },
    },
  } as unknown as ProjectSpecification;
};

describe('matchIds', () => {
  it('gives the old model the new ids when only the ids changed, references included', () => {
    expect(matchIds(build('a'), build('b'))).toEqual(build('b'));
  });

  it('hands back the same object when every id is known', () => {
    const before = build('a');
    expect(matchIds(before, build('a', { users: 'people' }))).toBe(before);
  });

  it('keeps a table and a column apart whose name changed together with the id', () => {
    const { tables } = matchIds(build('a'), build('b', { users: 'people', 'users.kind': 'sort' }));
    expect(Object.keys(tables!)).toEqual(['a-users', 'b-orders']);
    expect(tables!['b-orders']!.columns.map((column) => column.id)).toEqual(['b-orders.id', 'b-orders.user']);
  });

  it('does not take a new table for one that lives on under another name', () => {
    const now = build('a', { users: 'people' });
    now.tables!['x'] = { databaseId: 'a-main', name: 'users', columns: [], foreignKeys: [] } as never;
    const before = build('a');
    expect(matchIds(before, now)).toBe(before);
  });

  it('leaves a name alone that two old elements share', () => {
    const before = build('a');
    before.databases!['a-twin'] = { name: 'main' } as never;
    expect(Object.keys(matchIds(before, build('b')).databases!)).toEqual(['a-main', 'a-twin']);
  });

  it('takes a model without databases', () => {
    const bare = { name: 'p', slug: 'p' } as unknown as ProjectSpecification;
    expect(matchIds(bare, build('a'))).toBe(bare);
    expect(matchIds(build('a'), bare)).toEqual(build('a'));
  });
});
