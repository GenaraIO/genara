import { describe, expect, it } from 'bun:test';
import { nameOwners, unnamedOwners } from '../src/owners';

const ns = '308fb462-498e-4237-bd7f-f75c70b0d4c9';

describe('the owner of a platform project', () => {
  it('reads as the name of its namespace, where its id stood; userId, the same id, goes', () => {
    const answer = { id: 'p1', name: 'Shop', namespaceId: ns, createdAt: 'x', userId: ns, slug: 'shop' };
    expect(Object.entries(nameOwners(answer, new Map([[ns, 'raphael_schuetz']])) as object)).toEqual([
      ['id', 'p1'],
      ['name', 'Shop'],
      ['owner', 'raphael_schuetz'],
      ['createdAt', 'x'],
      ['slug', 'shop'],
    ]);
  });

  it('takes the name from the address, which then goes when it only repeats owner and slug', () => {
    const page = { data: [{ id: 'p1', slug: 'shop', namespaceId: ns, userId: ns, address: ['hondus', 'shop'] }], total: 1, page: 1, limit: 1 };
    expect(unnamedOwners(page)).toEqual([]);
    expect(nameOwners(page, new Map())).toEqual({ ...page, data: [{ id: 'p1', slug: 'shop', owner: 'hondus' }] });
  });

  it('keeps the ids with details, and an owner whose name is unknown as it is', () => {
    const answer = { namespaceId: ns, userId: ns };
    expect(nameOwners(answer, new Map([[ns, 'me']]), true)).toEqual({ owner: 'me', namespaceId: ns, userId: ns });
    expect(unnamedOwners(answer)).toEqual([ns]);
    expect(nameOwners(answer, new Map())).toEqual(answer);
  });
});
