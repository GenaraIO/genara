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

const compareVersions = (left: string, right: string): number => {
  const parts = (version: string) => version.split(/[.-]/).map((part) => Number(part) || 0);
  const [a, b] = [parts(left), parts(right)];
  for (let index = 0; index < Math.max(a.length, b.length); index++) if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) - (b[index] ?? 0);
  return 0;
};

/**
 * The catalog without the older names of a plugin: a renamed plugin stays in the registry under its old path, with the
 * same description and a lower version (genara/fastapi-service next to genara/fastapi). Of the rows that share their
 * description the one with the highest version stays; the hidden ones come back as `older`.
 */
export function hideOlderNames(rows: CatalogRow[]): { rows: CatalogRow[]; older: CatalogRow[] } {
  const newest = new Map<string, CatalogRow>();
  for (const row of rows) {
    const key = typeof row.description === 'string' && row.description.trim() ? row.description.trim() : `#${row.path ?? row.id}`;
    const kept = newest.get(key);
    if (!kept || compareVersions(row.version, kept.version) > 0) newest.set(key, row);
  }
  const shown = new Set(newest.values());
  return { rows: rows.filter((row) => shown.has(row)), older: rows.filter((row) => !shown.has(row)) };
}

/**
 * `plugin list`: list the plugins of the Genara catalog
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function pluginList(args: PluginListArgs): Promise<void> {
  const found = searchCatalog(await readPluginCatalog(), args.search).sort((left, right) => String(left.path ?? left.id).localeCompare(String(right.path ?? right.id)));
  const { rows, older } = args.all ? { rows: found, older: [] } : hideOlderNames(found);
  // --json gives the catalog rows as the registry has them; the table what it takes to pick one.
  if (currentFlags().json) return printAnswer(rows);
  if (rows.length === 0) return void console.log(args.search ? `no plugin in the catalog matches ${args.search}` : 'the catalog is empty');
  console.log(formatCatalog(rows, process.stdout.isTTY ? process.stdout.columns : undefined));
  if (older.length > 0) console.log(`\n${older.length} older name${older.length === 1 ? '' : 's'} of these plugins left out (${older.map((row) => row.path ?? row.id).join(', ')}); --all shows them.`);
  console.log('\nSwitch one on in the project: genara plugin enable genara/nestjs');
}

/** By category, each plugin with its version and the first sentence of what it does; the description is cut to the width. */
export function formatCatalog(rows: CatalogRow[], width?: number): string {
  const categories = [...new Set(rows.map((row) => String(row.category ?? '') || 'other'))].sort();
  const name = Math.max(...rows.map((row) => String(row.path ?? row.id).length));
  const version = Math.max(...rows.map((row) => row.version.length));
  const fit = (text: string): string => (width !== undefined && text.length > width ? `${text.slice(0, width - 1)}…` : text);
  return categories
    .map((category) => {
      const members = rows.filter((row) => (String(row.category ?? '') || 'other') === category);
      return [`${category.toUpperCase()}`, ...members.map((row) => fit(`  ${String(row.path ?? row.id).padEnd(name)}   ${row.version.padEnd(version)}   ${firstSentence(row.description)}`.trimEnd()))].join('\n');
    })
    .join('\n\n');
}
