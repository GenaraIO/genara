import { TYPESCRIPT } from '../declaration/languages/typescript/index.js';
import { createWriter, type CodeWriter, type ImportEntry, type ImportForm, type WriterLanguage } from './core.js';

/** Prettier's default `printWidth`. */
export const TYPESCRIPT_LINE_LENGTH = 80;

export type TypeScriptUseOptions = {
  as?: string;
  /** `type` writes `import type`, `default` and `namespace` bind the module under `name`. */
  form?: Exclude<ImportForm, 'module'>;
};

export type TypeScriptWriter = CodeWriter<TypeScriptUseOptions>;

const quote = (module: string): string => `'${module.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

/** Prettier's layout: one line if it fits, else one item per line with a trailing comma. */
export function wrapTypeScript(lineLength: number, indent: string, head: string, items: string[], tail: string): string {
  const flat = `${indent}${head}${items.join(', ')}${tail}`;
  if (flat.length <= lineLength || items.length === 0) return flat;
  const lines = items.map((item) => `${indent}  ${item},`);
  return [`${indent}${head.trimEnd()}`, ...lines, `${indent}${tail.trimStart()}`].join('\n');
}

/** `Name`, or `Name as Local` for an aliased import. */
export const formatTypeScriptSpecifier = (entry: ImportEntry): string =>
  entry.local === entry.name ? entry.name : `${entry.name} as ${entry.local}`;

function formatModule(lineLength: number, module: string, entries: ImportEntry[]): string[] {
  const from = quote(module);
  const formatNamed = (form: ImportForm, keyword: string): string[] => {
    const specifiers = entries.filter((entry) => entry.form === form).map(formatTypeScriptSpecifier).sort();
    if (specifiers.length === 0) return [];
    return [wrapTypeScript(lineLength, '', `import ${keyword}{ `, specifiers, ` } from ${from};`)];
  };
  const formatBound = (form: ImportForm, prefix: string): string[] =>
    entries
      .filter((entry) => entry.form === form)
      .map((entry) => entry.local)
      .sort()
      .map((local) => `import ${prefix}${local} from ${from};`);
  return [...formatBound('default', ''), ...formatBound('namespace', '* as '), ...formatNamed('named', ''), ...formatNamed('type', 'type ')];
}

/**
 * Side-effect imports first, in the order they were used; then packages, then relative paths,
 * each group sorted by module like `mergeImports` and set apart by a blank line.
 */
export function formatTypeScriptImports(entries: ImportEntry[], lineLength: number = TYPESCRIPT_LINE_LENGTH): string {
  const effects = entries.filter((entry) => entry.form === 'module').map((entry) => `import ${quote(entry.module)};`);
  const byModule = new Map<string, ImportEntry[]>();
  for (const entry of entries) {
    if (entry.form !== 'module') byModule.set(entry.module, [...(byModule.get(entry.module) ?? []), entry]);
  }
  const modules = [...byModule.keys()].sort((left, right) => left.localeCompare(right));
  const formatGroup = (relative: boolean): string[] =>
    modules.filter((module) => module.startsWith('.') === relative).flatMap((module) => formatModule(lineLength, module, byModule.get(module)!));
  return [[...effects, ...formatGroup(false)], formatGroup(true)]
    .filter((lines) => lines.length > 0)
    .map((lines) => lines.join('\n'))
    .join('\n\n');
}

/** The TypeScript writer language: two-space indent, Prettier's wrapping at `lineLength`. */
export function buildTypeScriptLanguage(lineLength: number = TYPESCRIPT_LINE_LENGTH): WriterLanguage {
  return {
    indent: '  ',
    formatImports: (entries) => formatTypeScriptImports(entries, lineLength),
    wrap: (indent, head, items, tail) => wrapTypeScript(lineLength, indent, head, items, tail),
    pickModuleReference: () => '',
    uniqueName: TYPESCRIPT.uniqueName,
  };
}

/**
 * A writer for one TypeScript file. `use(module, name)` returns the name and records the import;
 * `use(module)` alone writes a side-effect import.
 */
export function createTypeScriptWriter(options: { lineLength?: number } = {}): TypeScriptWriter {
  return createWriter<TypeScriptUseOptions>(buildTypeScriptLanguage(options.lineLength));
}
