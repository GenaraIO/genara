import cloud from '../../cli-cloud/package.json';
import editCloud from '../../cli-edit-cloud/package.json';
import editLocal from '../../cli-edit-local/package.json';
import plugin from '../../cli-plugin/package.json';
import serve from '../../cli-serve/package.json';

/**
 * The official extensions and their command words, for help and install hints when one is not installed: the "genara"
 * block of each services/cli-<name>/package.json, bundled into the core.
 */
/** `name` is what `genara extension install <name>` takes. */
export type CatalogEntry = { name: string; package: string; summary: string; words: string[] };

type Manifest = { genara: { package: string; summary: string; commands: string[] } };
const entry = (name: string, manifest: Manifest): CatalogEntry => ({ name, package: manifest.genara.package, summary: manifest.genara.summary, words: manifest.genara.commands });

export const CATALOG: CatalogEntry[] = [entry('cloud', cloud), entry('serve', serve), entry('edit-local', editLocal), entry('edit-cloud', editCloud), entry('plugin', plugin)];

export const findCatalogEntry = (word: string): CatalogEntry | undefined => CATALOG.find((candidate) => candidate.words.includes(word));

/** A catalog entry by its short name or its package name. */
export const findByName = (name: string): CatalogEntry | undefined => CATALOG.find((candidate) => candidate.name === name || candidate.package === name);
