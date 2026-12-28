import type { PluginShowArgs } from '../types.js';
import { currentFlags, printAnswer } from '../../../../packages/cli-kit/src/commander';
import { CliError } from '../../../../packages/core/src/errors';
import type { CatalogRow } from '../../../../packages/core/src/plugins/registry';
import { readPluginCatalog } from './plugin-list.js';

/** An option as the manifest of a plugin declares it. */
export type PluginOption = {
  key: string; kind: string; label?: string; description?: string; default?: unknown; changeWarning?: string;
  min?: number; max?: number; pattern?: string; maxLength?: number; maxEntries?: number; of?: string;
  values?: { value: string; label?: string; description?: string }[];
};

const readOptions = (row: CatalogRow): PluginOption[] => (row.contributes as { options?: PluginOption[] } | undefined)?.options ?? [];

/** What may stand behind an option, in words. */
export function describeValues(option: PluginOption): string {
  if (option.kind === 'boolean') return 'true or false';
  if (option.kind === 'number') return `a whole number from ${option.min} to ${option.max}`;
  if (option.kind === 'enum') return (option.values ?? []).map((each) => each.value).join(' | ');
  if (option.kind === 'text') return option.pattern ? `a text like ${option.pattern}` : 'a text';
  if (option.kind === 'serviceGroups') return 'a list of {"name": …, "serviceIds": […]}';
  if (option.kind === 'groups') return `a list of {"name": …, "${option.of === 'databases' ? 'databaseIds' : 'serviceIds'}": […]}`;
  return option.pattern ? `a list of texts like ${option.pattern}` : 'a list of texts';
}

/** A value for the example: another one than the default where the option says which. */
function pickExample(option: PluginOption): unknown {
  if (option.kind === 'boolean') return !option.default;
  if (option.kind === 'enum') return option.values?.find((each) => each.value !== option.default)?.value ?? option.default;
  if (option.kind === 'number') return Number(option.default) < Number(option.max) ? Number(option.default) + 1 : option.min;
  return option.default;
}

/** What the plugin is chosen for, in words; undefined for one that serves the project as a whole. */
function describeElements(row: CatalogRow): string | undefined {
  const kinds = (row.appliesTo as string[] | undefined) ?? [];
  // Two words in the manifest, such as cronJob and externalTool.
  return kinds.length === 0 ? undefined : `Applies to: ${kinds.map((kind) => `${kind.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}s`).join(', ')}`;
}

/** The plugin, each option with its values and its default, and the line that sets one. */
export function formatPlugin(row: CatalogRow): string {
  const path = String(row.path ?? row.id);
  const options = readOptions(row);
  const about = [`${path} ${row.version}`, ...(typeof row.description === 'string' ? [row.description] : []), ...[describeElements(row)].filter((line) => line !== undefined)];
  if (options.length === 0) return [...about, '', `It takes no options. Install it: genara install ${path}`].join('\n');
  const listed = options.flatMap((option) => [
    '',
    `  ${option.key}: ${describeValues(option)} (default ${JSON.stringify(option.default)})`,
    ...[option.description ?? option.label, option.changeWarning].filter(Boolean).map((text) => `    ${text}`),
  ]);
  const shown = options.find((option) => ['boolean', 'enum', 'number'].includes(option.kind)) ?? options[0]!;
  return [...about, '', 'Options:', ...listed.slice(1), '', 'Set one, also on an installed plugin:', `  genara install ${path} --config '${JSON.stringify({ [shown.key]: pickExample(shown) })}'`].join('\n');
}

/** The plugin of a path; a name alone means the namespace genara. */
export function findPlugin(rows: CatalogRow[], name: string): CatalogRow {
  // A version behind the name, which the catalog does not keep.
  const path = name.trim().toLowerCase().replace(/@[^@/]*$/, '');
  const wanted = path.includes('/') ? path : `genara/${path}`;
  const found = rows.find((row) => String(row.path ?? row.id).toLowerCase() === wanted);
  if (found) return found;
  const word = wanted.split('/').at(-1)!;
  const alike = rows.map((row) => String(row.path ?? row.id)).filter((each) => each.includes(word) || word.includes(each.split('/').at(-1)!));
  throw new CliError('not_found', `no plugin ${wanted} in the catalog`, `${alike.length > 0 ? `Alike: ${alike.join(', ')}. ` : ''}\`genara plugin list\` shows them all.`);
}

/** `plugin show`: show what a plugin does and the options it takes */
export async function pluginShow(args: PluginShowArgs): Promise<void> {
  const row = findPlugin(await readPluginCatalog(), args.plugin);
  if (currentFlags().json) return printAnswer({ plugin: row.path ?? row.id, version: row.version, description: row.description, appliesTo: row.appliesTo ?? [], options: readOptions(row) });
  console.log(formatPlugin(row));
}
