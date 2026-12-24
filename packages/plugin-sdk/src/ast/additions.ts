import ts from 'typescript';
import { readElements, syntaxErrors, type SourceElement, type SourceMember } from './elements.js';

/** One name an import binds: `Get2` for `Get as Get2` from `@nestjs/common`. */
type Binding = { from: string; local: string; text: string; isType: boolean };

/** The names the named imports bind, and whether the file has imports of another form as well. */
function readBindings(source: string): { bindings: Binding[]; hasOthers: boolean } {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const bindings: Binding[] = [];
  let hasOthers = false;
  for (const statement of file.statements.filter(ts.isImportDeclaration)) {
    const clause = statement.importClause;
    if (!clause || clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) {
      hasOthers = true;
      continue;
    }
    const from = (statement.moduleSpecifier as ts.StringLiteral).text;
    for (const element of clause.namedBindings.elements) {
      const text = element.propertyName ? `${element.propertyName.text} as ${element.name.text}` : element.name.text;
      bindings.push({ from, local: element.name.text, text, isType: clause.isTypeOnly || element.isTypeOnly });
    }
  }
  return { bindings, hasOthers };
}

/** Every name the file binds at its top level, through imports of any form and through declarations. */
function readTopLevelNames(source: string): Set<string> {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const names = new Set(readElements(source).filter((element) => element.kind !== 'import').map((element) => element.name));
  for (const { importClause } of file.statements.filter(ts.isImportDeclaration)) {
    if (importClause?.name) names.add(importClause.name.text);
    const bindings = importClause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) names.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) for (const element of bindings.elements) names.add(element.name.text);
  }
  return names;
}

const isDeclaration = (element: SourceElement): boolean => element.kind !== 'import';

/** The source without its imports and the given members, with all whitespace gone: what two renders have to share. */
function reduce(source: string, elements: SourceElement[], without: SourceMember[]): string {
  const cuts = [...elements.filter((element) => !isDeclaration(element)), ...without].sort((left, right) => right.start - left.start);
  return cuts.reduce((text, cut) => text.slice(0, cut.start) + text.slice(cut.end), source).replace(/\s+/g, '');
}

type Addition = { classId: string; member: SourceMember; before: string[] };

/** The class members `after` has and `before` lacks, each with the ids of the members in front of it; null when anything else differs. */
function findAdditions(before: string, after: string): Addition[] | null {
  const [old, next] = [readElements(before), readElements(after)];
  const known = new Set(old.flatMap((element) => element.members).map((member) => member.id));
  const additions = next.flatMap((element) =>
    element.kind === 'class'
      ? element.members.flatMap((member, index) => (known.has(member.id) ? [] : [{ classId: element.id, member, before: element.members.slice(0, index).map((each) => each.id) }]))
      : [],
  );
  return reduce(before, old, []) === reduce(after, next, additions.map((addition) => addition.member)) ? additions : null;
}

function insertMember(source: string, { classId, member, before }: Addition): string | null {
  const owner = readElements(source).find((element) => element.id === classId);
  // A method of that name is already there: whether it is the same one is for a person to say.
  if (!owner || owner.members.some((each) => each.name === member.name)) return null;
  const previous = owner.members.filter((each) => before.includes(each.id)).at(-1);
  if (previous) return `${source.slice(0, previous.end)}\n\n  ${member.text}${source.slice(previous.end)}`;
  const brace = owner.end - 1;
  return `${source.slice(0, brace).trimEnd()}\n\n  ${member.text}\n${source.slice(brace)}`;
}

function insertImport(source: string, binding: Binding): string {
  const line = `import ${binding.isType ? 'type ' : ''}{ ${binding.text} } from '${binding.from}';`;
  const last = readElements(source).filter((element) => element.kind === 'import').at(-1);
  return last ? `${source.slice(0, last.end)}\n${line}${source.slice(last.end)}` : `${line}\n\n${source}`;
}

/**
 * What a new render adds, put into a file that was edited by hand: the new members of its classes, each behind the one it
 * follows in the render, and the imports they need. Null when the render changed anything else, when the file lacks the class
 * or has the member already, or when a name an import binds means something else there.
 */
export function addToEdited(edited: string, before: string, after: string): string | null {
  if (syntaxErrors(edited).length > 0) return null;
  const additions = findAdditions(before, after);
  const [old, next, own] = [readBindings(before), readBindings(after), readBindings(edited)];
  // Only named imports are put in below, so a render with another form is left to a person.
  if (additions === null || old.hasOthers || next.hasOthers) return null;

  let result = edited;
  for (const addition of additions) {
    const inserted = insertMember(result, addition);
    if (inserted === null) return null;
    result = inserted;
  }

  const names = readTopLevelNames(edited);
  const text = additions.map((addition) => addition.member.text).join('\n');
  for (const binding of next.bindings) {
    const isNew = !old.bindings.some((each) => each.from === binding.from && each.text === binding.text);
    // The name as a whole word: an import the edit took out comes back when a new member names it.
    const isMissing = new RegExp(`(?<![\\w$])${binding.local.replaceAll('$', '\\$')}(?![\\w$])`).test(text);
    if (!isNew && !isMissing) continue;
    if (!names.has(binding.local)) result = insertImport(result, binding);
    else if (!own.bindings.some((each) => each.from === binding.from && each.text === binding.text)) return null;
  }
  return syntaxErrors(result).length === 0 ? result : null;
}
