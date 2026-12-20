import ts from 'typescript';

// Appends one import after the last one without re-sorting the block: a re-sorted import order fails the add/remove round-trip.
export function addImport(source: string, line: string): string {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const declarations = file.statements.filter(ts.isImportDeclaration);
  const specifier = /from\s+['"]([^'"]+)['"]/.exec(line)?.[1];
  if (declarations.some((d) => d.moduleSpecifier.getText(file).replace(/['"]/g, '') === specifier)) return source;

  const last = declarations[declarations.length - 1];
  if (!last) return `${line}\n\n${source.trimStart()}`;
  const end = last.getEnd();
  return `${source.slice(0, end)}\n${line}${source.slice(end)}`;
}
