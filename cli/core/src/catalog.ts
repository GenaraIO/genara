/**
 * The official extensions and their command words, for help and install hints when one is not installed.
 * A test holds this list equal to the "genara" block of each cli/<name>/package.json.
 */
/** `name` is what `genara extension install <name>` takes. */
export type CatalogEntry = { name: string; package: string; summary: string; words: string[] };

const NOUNS = ['projects', 'services', 'endpoints', 'processes', 'data-types', 'enums', 'events', 'cron-jobs', 'databases', 'tables', 'collections', 'variables', 'rule-sets', 'external-tools', 'workflows'];

export const CATALOG: CatalogEntry[] = [
  { name: 'cloud', package: '@genara-io/cli-cloud', summary: 'the Genara platform: sign in, link a folder, pull renders, publish plugins', words: ['login', 'link', 'run', 'watch', 'publish'] },
  { name: 'serve', package: '@genara-io/cli-serve', summary: 'the web app and the local database: serve, init', words: ['serve', 'init'] },
  { name: 'edit-local', package: '@genara-io/cli-edit-local', summary: 'edit local projects: services, endpoints, data types and the rest (needs the serve extension)', words: NOUNS },
  { name: 'edit-cloud', package: '@genara-io/cli-edit-cloud', summary: 'edit platform projects: genara cloud <noun> <verb> (needs genara login)', words: ['cloud'] },
  { name: 'plugin', package: '@genara-io/cli-plugin', summary: 'plugin authoring: preview, pack and trust plugins, render a spec file offline', words: ['render', 'plugin'] },
];

export const findCatalogEntry = (word: string): CatalogEntry | undefined => CATALOG.find((entry) => entry.words.includes(word));

/** A catalog entry by its short name or its package name. */
export const findByName = (name: string): CatalogEntry | undefined => CATALOG.find((entry) => entry.name === name || entry.package === name);
