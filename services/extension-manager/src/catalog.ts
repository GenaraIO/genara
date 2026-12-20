import localWorkspace from '../../local-workspace/package.json';
import modelEditorCloud from '../../model-editor-cloud/package.json';
import modelEditorLocal from '../../model-editor-local/package.json';
import pluginAuthoring from '../../plugin-authoring/package.json';
import renderSync from '../../render-sync/package.json';

/**
 * The official extensions and their command words, for help and install hints when one is not installed: the "genara"
 * block of each extension's services/<name>/package.json, bundled into the core.
 */
/** `name` is what `genara extension install <name>` takes. */
export type CatalogEntry = { name: string; package: string; summary: string; words: string[] };

type Manifest = { genara: { package: string; summary: string; commands: string[] } };
const entry = (name: string, manifest: Manifest): CatalogEntry => ({ name, package: manifest.genara.package, summary: manifest.genara.summary, words: manifest.genara.commands });

// In the order the overview lists their commands: the platform, the local app, editing, plugins.
export const CATALOG: CatalogEntry[] = [
  entry('render-sync', renderSync),
  entry('local-workspace', localWorkspace),
  entry('model-editor-cloud', modelEditorCloud),
  entry('plugin-authoring', pluginAuthoring),
  entry('model-editor-local', modelEditorLocal),
];

export const findCatalogEntry = (word: string): CatalogEntry | undefined => CATALOG.find((candidate) => candidate.words.includes(word));

/** A catalog entry by its short name or its package name. */
export const findByName = (name: string): CatalogEntry | undefined => CATALOG.find((candidate) => candidate.name === name || candidate.package === name);
