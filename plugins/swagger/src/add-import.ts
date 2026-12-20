import ts from 'typescript';

/**
 * Adds one import line after the last existing one, WITHOUT touching the lines already there.
 *
 * Why not the SDK's `mergeImports`/`withImports`: they canonicalise the whole import block
 * (external packages first, then relative, alphabetically inside each group). For a file the
 * plugin OWNS that is exactly right — a stable order keeps re-renders diff-free. For a file it
 * only visits it is not: `src/main.ts` belongs to io.genara.nestjs-service, whose template emits
 * a deliberate order (NestFactory, AppModule, ValidationPipe, dotenv). Rewriting it makes the
 * mandatory add/remove test fail for a reason that has nothing to do with Swagger — measured:
 * after add-then-remove, main.ts came back with sorted imports and the round-trip was no longer
 * byte-identical. A plugin should change what it came for and nothing else.
 */
export function addImport(source: string, line: string): string {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const declarations = file.statements.filter(ts.isImportDeclaration);

  const specifier = /from\s+['"]([^'"]+)['"]/.exec(line)?.[1];
  const already = declarations.some(
    (declaration) => declaration.moduleSpecifier.getText(file).replace(/['"]/g, '') === specifier,
  );
  if (already) return source;

  const last = declarations[declarations.length - 1];
  if (!last) return `${line}\n\n${source.trimStart()}`;

  const end = last.getEnd();
  return `${source.slice(0, end)}\n${line}${source.slice(end)}`;
}
