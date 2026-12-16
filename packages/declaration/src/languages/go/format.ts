import { formatGoString } from './literal.js';

/** One import as the Go renderers collect it: a module path, or an alias, a space and the path. */
const parseImport = (entry: string): { alias: string; path: string } => {
  const at = entry.indexOf(' ');
  return at < 0 ? { alias: '', path: entry } : { alias: entry.slice(0, at), path: entry.slice(at + 1) };
};

/**
 * A Go import block as gofmt and goimports leave it: the standard library first, then the rest, each sorted by path.
 * Empty when nothing is imported.
 */
export function formatGoImports(imports: Iterable<string>): string {
  const parsed = [...new Set(imports)].map(parseImport).sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  // The standard library is every path whose first element has no dot.
  const standard = parsed.filter((entry) => !entry.path.split('/')[0]!.includes('.'));
  const external = parsed.filter((entry) => entry.path.split('/')[0]!.includes('.'));
  const line = ({ alias, path }: { alias: string; path: string }) => `\t${alias === '' ? '' : `${alias} `}${formatGoString(path)}`;
  const groups = [standard, external].filter((group) => group.length > 0).map((group) => group.map(line).join('\n'));
  return groups.length === 0 ? '' : `import (\n${groups.join('\n\n')}\n)`;
}
