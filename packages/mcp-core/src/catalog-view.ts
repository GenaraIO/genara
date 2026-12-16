import type { CatalogPlugin } from './api';

export type CatalogFilter = { query?: string; ids?: string[]; view?: 'summary' | 'full' };
export type CatalogSummary = Pick<CatalogPlugin, 'id' | 'name' | 'version' | 'deprecated'> & { description: string };

// The first sentence: up to and with the first full stop that ends a word, or the whole text.
const FIRST_SENTENCE = /^.*?[a-z0-9)]\.(?=\s|$)/is;

/** Narrows the catalog to ids or a search text; without a filter the summary is the default, with one the full entries. */
export function filterCatalog(plugins: CatalogPlugin[], filter: CatalogFilter): CatalogPlugin[] | CatalogSummary[] {
  // Splits the search text at runs of whitespace into words.
  const words = (filter.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const picked = plugins.filter(
    (plugin) =>
      (!filter.ids?.length || filter.ids.includes(plugin.id)) &&
      words.every((word) => `${plugin.id} ${plugin.name} ${plugin.description}`.toLowerCase().includes(word)),
  );
  const view = filter.view ?? (filter.ids?.length || words.length ? 'full' : 'summary');
  if (view === 'full') return picked;
  return picked.map(({ id, name, version, deprecated, description }) => ({
    id,
    name,
    ...(version !== undefined && { version }),
    ...(deprecated !== undefined && { deprecated }),
    description: FIRST_SENTENCE.exec(description)?.[0] ?? description,
  }));
}
