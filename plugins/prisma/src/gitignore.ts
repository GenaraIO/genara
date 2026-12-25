import type { PluginContext } from '@genara-io/plugin-sdk';
import { inUnit, type Unit } from './units';

// The generated client next to each schema: prisma/generated/ or prisma/<name>/generated/.
const CLIENT = '/prisma/**/generated/';
// The SQLite files at their default address, with the journal files beside them.
const SQLITE_FILES = '/data/*.db*';

/** What Prisma leaves in an app stays out of Git; the .gitignore of the framework keeps its lines. */
export async function addIgnored(ctx: PluginContext, unit: Unit, sqlite: boolean): Promise<void> {
  const path = inUnit(unit, '.gitignore');
  const ignored = (await ctx.workspace.read(path)) ?? '';
  const missing = [CLIENT, ...(sqlite ? [SQLITE_FILES] : [])].filter((line) => !ignored.split('\n').includes(line));
  if (missing.length === 0) return;
  // Trailing newlines collapse to exactly one before the block.
  const head = ignored === '' ? '' : `${ignored.replace(/\n*$/, '\n')}\n`;
  await ctx.workspace.write(path, `${head}# prisma\n${missing.join('\n')}\n`);
}
