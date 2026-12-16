import { describe, expect, it } from 'bun:test';
import { buildCatalogPlugin, type CatalogPlugin } from '../src/api';
import { filterCatalog } from '../src/catalog-view';

const plugin = (id: string, description: string, extra: Partial<CatalogPlugin> = {}): CatalogPlugin => ({ id, name: id.split('/')[1]!, description, options: [], rules: [], ...extra }) as CatalogPlugin;
const catalog = [plugin('genara/nestjs', 'NestJS apps for the services. One group is a monolith.', { version: '0.2.0' }), plugin('genara/sqlite', 'SQLite as a file', { deprecated: 'use x' })];

describe('catalog filter', () => {
  it('summarises the whole catalog without a filter', () => {
    expect(filterCatalog(catalog, {})).toEqual([
      { id: 'genara/nestjs', name: 'nestjs', version: '0.2.0', description: 'NestJS apps for the services.' },
      { id: 'genara/sqlite', name: 'sqlite', deprecated: 'use x', description: 'SQLite as a file' },
    ]);
  });

  it('returns full entries for a query or ids, and a summary on request', () => {
    expect(filterCatalog(catalog, { query: 'SQLite file' })).toEqual([catalog[1]!]);
    expect(filterCatalog(catalog, { ids: ['genara/nestjs'] })).toEqual([catalog[0]!]);
    expect(filterCatalog(catalog, { query: 'monolith', view: 'summary' })).toEqual([{ id: 'genara/nestjs', name: 'nestjs', version: '0.2.0', description: 'NestJS apps for the services.' }]);
    expect(filterCatalog(catalog, { view: 'full' })).toEqual(catalog);
  });

  it('names the bound and the members of a groups option', () => {
    const option = { key: 'groups', kind: 'groups', of: 'databases', default: [], maxGroups: 20 };
    const entry = buildCatalogPlugin({ id: 'acme/files', path: 'genara/sqlite', description: 'Files.', contributes: { options: [option] } });
    expect(entry.options).toEqual([{ key: 'groups', type: 'groups', default: [], maxGroups: 20, of: 'databases' }]);
  });
});
