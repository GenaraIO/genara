import type { PluginListArgs } from '../types.js';
import { currentFlags, printAnswer } from '../../../../packages/cli-kit/src/commander';
import { getRegistryUrl, readRegistryCatalog, type CatalogRow } from '../../../../packages/core/src/plugins/registry';
import { openLocalApi } from '../../../../packages/cli-kit/src/studio-link';
import { CliError } from '../../../../packages/core/src/errors';

/** The first sentence of a description: a table row has room for what a plugin does, not for how. */
export const firstSentence = (text: unknown): string => (typeof text === 'string' ? (/^.*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text.trim()) : '');

/** The rows whose path, display name or description contains the search, case ignored; all without one. */
export function searchCatalog(rows: CatalogRow[], search: string | undefined): CatalogRow[] {
  const wanted = search?.trim().toLowerCase();
  if (!wanted) return rows;
  return rows.filter((row) => [row.path ?? row.id, row.displayName, row.description].some((value) => typeof value === 'string' && value.toLowerCase().includes(wanted)));
}

/**
 * The catalog: the registry's; with the registry switched off (an empty GENARA_REGISTRY_URL) the plugins registered in
 * the local database, which only local-workspace opens.
 */
export async function readPluginCatalog(): Promise<CatalogRow[]> {
  if (getRegistryUrl()) return readRegistryCatalog();
  const link = openLocalApi();
  try {
    const answer = await link.call({ method: 'GET', segments: ['plugin', 'catalog'] });
    if (answer.status !== 200 || !Array.isArray(answer.body)) throw new CliError('error', `the local catalog answered ${answer.status}`, 'GENARA_REGISTRY_URL is empty, so only the local plugins are listed.');
    return answer.body as CatalogRow[];
  } finally {
    link.close();
  }
}

/**
 * `plugin list`: list the plugins of the Genara catalog
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function pluginList(args: PluginListArgs): Promise<void> {
  const rows = searchCatalog(await readPluginCatalog(), args.search).sort((left, right) => String(left.path ?? left.id).localeCompare(String(right.path ?? right.id)));
  // --json gives the catalog rows as the registry has them; the table what it takes to pick one.
  if (currentFlags().json) return printAnswer(rows);
  if (rows.length === 0) return void console.log(args.search ? `no plugin in the catalog matches ${args.search}` : 'the catalog is empty');
  console.log(formatCatalog(rows, process.stdout.isTTY ? process.stdout.columns : undefined));
  console.log('\nInstall one: genara model plugins update <namespace> <name> --enabled, such as genara nestjs.');
}

/** Plugin, version, category and the first sentence of what it does; the description is cut to the width. */
export function formatCatalog(rows: CatalogRow[], width?: number): string {
  const lines = [['PLUGIN', 'VERSION', 'CATEGORY', 'WHAT IT DOES'], ...rows.map((row) => [String(row.path ?? row.id), row.version, String(row.category ?? ''), firstSentence(row.description)])];
  const widths = [0, 1, 2].map((index) => Math.max(...lines.map((line) => line[index]!.length)));
  return lines
    .map((line) => {
      const text = line.map((value, index) => (index < 3 ? value.padEnd(widths[index]!) : value)).join('   ').trimEnd();
      return width !== undefined && text.length > width ? `${text.slice(0, width - 1)}…` : text;
    })
    .join('\n');
}
