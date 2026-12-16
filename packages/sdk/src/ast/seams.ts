import ts from 'typescript';
import { mergeImports, readImports, withImports } from './imports.js';
import { matches, type SeamContribution } from '../render/directives.js';
import type { Scope } from '../render/placeholders.js';
import { fill } from '../render/placeholders.js';

export type SeamTarget = {
  path: string;
  source: string;
  /** Scope per member id, so a decorator can be conditional on endpoint properties. */
  memberScopes?: Record<string, Scope>;
};

export type SeamResult = { source: string; applied: string[]; skipped: string[] };

const indentOf = (source: string, position: number): string => {
  const lineStart = source.lastIndexOf('\n', position - 1) + 1;
  return source.slice(lineStart, position).match(/^\s*/)?.[0] ?? '';
};

/**
 * Adds a decorator above a class member, unless an equal one is already there. Idempotent by
 * decorator name: re-running the generator must not stack `@UseGuards` three times.
 */
export function applyDecorators(
  target: SeamTarget,
  contributions: NonNullable<SeamContribution['decorators']>,
): SeamResult {
  const applied: string[] = [];
  const skipped: string[] = [];
  let source = target.source;

  type Insert = { position: number; text: string };
  const inserts: Insert[] = [];

  const file = ts.createSourceFile(target.path, source, ts.ScriptTarget.Latest, true);

  for (const statement of file.statements) {
    if (!ts.isClassDeclaration(statement) || !statement.name) continue;
    const ownerId = `class:${statement.name.text}`;

    for (const member of statement.members) {
      if (!ts.isMethodDeclaration(member) || !member.name) continue;

      const memberId = `${ownerId}/method:${member.name.getText(file)}`;
      const scope = target.memberScopes?.[memberId] ?? {};
      const present = (ts.getDecorators(member) ?? []).map((decorator) =>
        decorator.getText(file),
      );

      for (const contribution of contributions) {
        if (contribution.target !== 'endpoint') continue;
        if (!matches(contribution.when, scope)) continue;

        const text = fill(contribution.decorator, scope).text;
        const name = text.replace(/^@/, '').split('(')[0];

        if (present.some((existing) => existing.replace(/^@/, '').split('(')[0] === name)) {
          skipped.push(`${memberId}: ${name} already present`);
          continue;
        }

        const position = (ts.getDecorators(member) ?? [])[0]?.getStart(file) ?? member.getStart(file);
        inserts.push({ position, text: `${text}\n${indentOf(source, position)}` });
        applied.push(`${memberId}: ${name}`);
      }
    }
  }

  for (const insert of [...inserts].sort((left, right) => right.position - left.position)) {
    source = source.slice(0, insert.position) + insert.text + source.slice(insert.position);
  }

  const imports = contributions.flatMap((contribution) => contribution.imports ?? []);
  if (applied.length > 0 && imports.length > 0) {
    source = withImports(source, mergeImports(readImports(source), imports));
  }

  return { source, applied, skipped };
}

export type ModuleArrayProperty = 'imports' | 'providers' | 'controllers' | 'exports';

/**
 * Registers a symbol in one of a module's `@Module({ ... })` arrays. Works on the array literal
 * rather than on text, so formatting and the user's own entries survive.
 */
export function applyModuleRegistration(
  target: SeamTarget,
  property: ModuleArrayProperty,
  contributions: NonNullable<SeamContribution['moduleImports']>,
): SeamResult {
  const applied: string[] = [];
  const skipped: string[] = [];
  let source = target.source;

  const file = ts.createSourceFile(target.path, source, ts.ScriptTarget.Latest, true);

  const arrays: { position: number; existing: string[]; end: number }[] = [];

  for (const statement of file.statements) {
    if (!ts.isClassDeclaration(statement)) continue;

    for (const decorator of ts.getDecorators(statement) ?? []) {
      if (!ts.isCallExpression(decorator.expression)) continue;
      if (decorator.expression.expression.getText(file) !== 'Module') continue;

      const [argument] = decorator.expression.arguments;
      if (!argument || !ts.isObjectLiteralExpression(argument)) continue;

      const entryNode = argument.properties.find(
        (entry) => ts.isPropertyAssignment(entry) && entry.name.getText(file) === property,
      );
      if (!entryNode || !ts.isPropertyAssignment(entryNode)) continue;
      if (!ts.isArrayLiteralExpression(entryNode.initializer)) continue;

      arrays.push({
        position: entryNode.initializer.getStart(file) + 1,
        end: entryNode.initializer.getEnd() - 1,
        existing: entryNode.initializer.elements.map((element) => element.getText(file)),
      });
    }
  }

  const array = arrays[0];
  if (!array) {
    return {
      source,
      applied,
      skipped: contributions.map((c) => `${c.symbol}: no @Module ${property} array`),
    };
  }

  const additions: string[] = [];
  for (const contribution of contributions) {
    const entry = contribution.register ?? contribution.symbol;
    if (array.existing.some((element) => element.startsWith(contribution.symbol))) {
      skipped.push(`${contribution.symbol} already registered`);
      continue;
    }
    additions.push(entry);
    applied.push(contribution.symbol);
  }

  if (additions.length > 0) {
    const inner = source.slice(array.position, array.end);
    const separator = inner.trim().length > 0 ? ', ' : '';
    source =
      source.slice(0, array.end) + separator + additions.join(', ') + source.slice(array.end);

    const imports = contributions.map(
      (contribution) => `import { ${contribution.symbol} } from '${contribution.from}';`,
    );
    source = withImports(source, mergeImports(readImports(source), imports));
  }

  return { source, applied, skipped };
}

export function applyModuleImports(
  target: SeamTarget,
  contributions: NonNullable<SeamContribution['moduleImports']>,
): SeamResult {
  return applyModuleRegistration(target, 'imports', contributions);
}

/**
 * Inserts a call into the bootstrap function before `app.listen(...)`. The anchor is the listen
 * call itself, not a comment marker — a marker is something the user can delete by accident.
 */
export function applyBootstrap(
  target: SeamTarget,
  contributions: NonNullable<SeamContribution['bootstrap']>,
): SeamResult {
  const applied: string[] = [];
  const skipped: string[] = [];
  let source = target.source;

  const file = ts.createSourceFile(target.path, source, ts.ScriptTarget.Latest, true);
  let anchor: number | null = null;

  const visit = (node: ts.Node): void => {
    if (
      anchor === null &&
      ts.isCallExpression(node) &&
      node.expression.getText(file).endsWith('.listen')
    ) {
      // The whole statement, so the insert lands on its own line above it.
      let statement: ts.Node = node;
      while (statement.parent && !ts.isExpressionStatement(statement)) statement = statement.parent;
      anchor = statement.getStart(file);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);

  if (anchor === null) {
    return { source, applied, skipped: contributions.map((c) => `${c.call}: no app.listen found`) };
  }

  const indent = indentOf(source, anchor);
  const pending = contributions.filter((contribution) => {
    if (source.includes(contribution.call)) {
      skipped.push(`${contribution.call} already present`);
      return false;
    }
    applied.push(contribution.call);
    return true;
  });

  if (pending.length > 0) {
    const block = pending.map((contribution) => `${contribution.call};`).join(`\n${indent}`);
    source = source.slice(0, anchor) + `${block}\n${indent}` + source.slice(anchor);

    const imports = pending.flatMap((contribution) => contribution.imports ?? []);
    if (imports.length > 0) source = withImports(source, mergeImports(readImports(source), imports));
  }

  return { source, applied, skipped };
}

export function applySeams(target: SeamTarget, seams: SeamContribution): SeamResult {
  let current = target.source;
  const applied: string[] = [];
  const skipped: string[] = [];

  const run = (result: SeamResult) => {
    current = result.source;
    applied.push(...result.applied);
    skipped.push(...result.skipped);
  };

  if (seams.moduleImports?.length) {
    run(applyModuleImports({ ...target, source: current }, seams.moduleImports));
  }
  if (seams.decorators?.length) {
    run(applyDecorators({ ...target, source: current }, seams.decorators));
  }
  if (seams.bootstrap?.length) {
    run(applyBootstrap({ ...target, source: current }, seams.bootstrap));
  }

  return { source: current, applied, skipped };
}
