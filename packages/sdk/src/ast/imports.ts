import ts from 'typescript';

export type ImportSpec = {
  symbols: string[];
  from: string;
  isDefault?: boolean;
  /** `import * as ns from 'x'` — binds ONE local name, and nothing folds into it. */
  isNamespace?: boolean;
  isTypeOnly?: boolean;
};

const parse = (line: string): ImportSpec | null => {
  const file = ts.createSourceFile('import.ts', line, ts.ScriptTarget.Latest, true);
  const statement = file.statements[0];
  if (!statement || !ts.isImportDeclaration(statement)) return null;

  const from = statement.moduleSpecifier.getText(file).replace(/['"]/g, '');
  const clause = statement.importClause;
  if (!clause) return { symbols: [], from };

  if (clause.name && !clause.namedBindings) {
    return { symbols: [clause.name.text], from, isDefault: true, isTypeOnly: clause.isTypeOnly };
  }

  // Before the named case: a namespace binding IS a namedBindings node, and reading it as a
  // named import loses the local name -- the import then comes back out as a bare side-effect
  // line and every `ns.member` below it stops compiling.
  if (clause.namedBindings && ts.isNamespaceImport(clause.namedBindings)) {
    return {
      symbols: [clause.namedBindings.name.text],
      from,
      isNamespace: true,
      isTypeOnly: clause.isTypeOnly,
    };
  }

  if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
    return {
      symbols: clause.namedBindings.elements.map((element) => element.getText(file)),
      from,
      isTypeOnly: clause.isTypeOnly,
    };
  }

  return { symbols: [], from };
};

const format = (spec: ImportSpec): string => {
  const type = spec.isTypeOnly ? 'type ' : '';
  if (spec.symbols.length === 0) return `import '${spec.from}';`;
  if (spec.isNamespace) return `import ${type}* as ${spec.symbols[0]} from '${spec.from}';`;
  if (spec.isDefault) return `import ${type}${spec.symbols[0]} from '${spec.from}';`;
  return `import ${type}{ ${spec.symbols.join(', ')} } from '${spec.from}';`;
};

/**
 * Merges import lines by module, so two plugins pulling from `@nestjs/common` produce one
 * statement instead of two. Default and named imports of the same module stay separate lines —
 * combining them is legal TypeScript but reads worse than it is worth.
 */
export function mergeImports(existing: string[], added: string[]): string[] {
  const specs = [...existing, ...added]
    .map((line) => parse(line.trim()))
    .filter((spec): spec is ImportSpec => spec !== null);

  const byKey = new Map<string, ImportSpec>();

  for (const spec of specs) {
    // A namespace import is keyed by its LOCAL NAME as well: two of the same module under
    // different names are two statements, and folding them would drop one binding silently.
    const shape = spec.isNamespace
      ? `namespace:${spec.symbols[0] ?? ''}`
      : spec.isDefault
        ? 'default'
        : 'named';
    const key = `${spec.from}|${shape}|${spec.isTypeOnly ? 'type' : 'value'}`;
    const found = byKey.get(key);

    if (!found) {
      byKey.set(key, { ...spec, symbols: [...spec.symbols] });
      continue;
    }

    for (const symbol of spec.symbols) {
      if (!found.symbols.includes(symbol)) found.symbols.push(symbol);
    }
  }

  const merged = [...byKey.values()].map((spec) => ({
    ...spec,
    symbols: spec.isDefault || spec.isNamespace ? spec.symbols : [...spec.symbols].sort(),
  }));

  // External packages before relative paths, alphabetically inside each group: a stable order is
  // what keeps a re-render from producing a diff nobody asked for.
  const rank = (spec: ImportSpec) => (spec.from.startsWith('.') ? 1 : 0);
  merged.sort((left, right) => rank(left) - rank(right) || left.from.localeCompare(right.from));

  return merged.map(format);
}

/** The import lines a file already has, in source order. */
export function readImports(source: string): string[] {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  return file.statements
    .filter(ts.isImportDeclaration)
    .map((statement) => source.slice(statement.getStart(file), statement.getEnd()));
}

/** Replaces the leading import block with `imports`, leaving everything below untouched. */
export function withImports(source: string, imports: string[]): string {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const declarations = file.statements.filter(ts.isImportDeclaration);

  const body =
    declarations.length === 0
      ? source
      : source.slice(declarations[declarations.length - 1]!.getEnd()).replace(/^\r?\n/, '');

  const block = imports.length > 0 ? `${imports.join('\n')}\n\n` : '';
  return `${block}${body.trimStart()}`;
}
