import { describe, expect, it } from 'bun:test';
import { withIconAddresses } from '../src/plugins/registry';

describe('the icons of a catalog row', () => {
  it('get the address of the registry; a full address and a row without icons stay', () => {
    const row = { id: 'genara/zod', version: '1.0.0', iconUrl: '/public/icons/ab.png', iconDarkUrl: null };
    expect(withIconAddresses(row, 'https://registry.genara.io/')).toEqual({ ...row, iconUrl: 'https://registry.genara.io/public/icons/ab.png', iconDarkUrl: null });
    expect(withIconAddresses({ ...row, iconUrl: 'https://cdn.x/a.png' }, 'https://r').iconUrl).toBe('https://cdn.x/a.png');
    expect(withIconAddresses({ id: 'a', version: '1' }, 'https://r')).toEqual({ id: 'a', version: '1' });
    expect(withIconAddresses(row, null).iconUrl).toBe('/public/icons/ab.png');
  });
});
