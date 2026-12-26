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

// Whitespace of any kind and length.
const squeeze = (text: string): string => text.replace(/\s+/g, '');

/** The source without its imports and the given members, with all whitespace gone: what two renders have to share. */
function reduce(source: string, elements: SourceElement[], without: SourceMember[]): string {
  const cuts = [...elements.filter((element) => !isDeclaration(element)), ...without].sort((left, right) => right.start - left.start);
  return squeeze(cuts.reduce((text, cut) => text.slice(0, cut.start) + text.slice(cut.end), source));
}

type Addition = { classId: string; member: SourceMember; before: string[] };

type Parameters = { start: number; end: number; list: string[] };

/** Where the parameters of a class member stand in its text, and each of them without whitespace; null when it takes none. */
function readParameters(member: SourceMember): Parameters | null {
  const head = 'class X {';
  const file = ts.createSourceFile('source.ts', `${head}${member.text}}`, ts.ScriptTarget.Latest, true);
  const node = file.statements.find(ts.isClassDeclaration)?.members[0];
  if (!node || !(ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node))) return null;
  // Up to the bracket that closes the list, so a comma or line break behind the last parameter belongs to it.
  const pos = node.parameters.pos;
  const end = node.getChildren(file).find((child) => child.kind === ts.SyntaxKind.CloseParenToken)!.getStart(file);
  return { start: pos - head.length, end: end - head.length, list: node.parameters.map((parameter) => squeeze(parameter.getText(file))) };
}

/** A member both renders have, whose parameters grew: `from` are those it had, `text` is the new list as rendered. */
type Growth = { id: string; from: string[]; text: string };

/** The parameters `after` adds to a member of `before`; null when it changes, moves or drops one, or anything around them. */
function findGrowth(before: SourceMember, after: SourceMember): Growth | null {
  const [old, next] = [readParameters(before), readParameters(after)];
  if (!old || !next) return null;
  const around = (member: SourceMember, { start, end }: Parameters): string => squeeze(member.text.slice(0, start) + member.text.slice(end));
  const kept = next.list.filter((parameter) => old.list.includes(parameter));
  if (around(before, old) !== around(after, next) || kept.join() !== old.list.join()) return null;
  return { id: before.id, from: old.list, text: after.text.slice(next.start, next.end) };
}

/** The members whose text differs between the renders, with what their parameters gained; null when one differs in another way. */
function findGrowths(old: SourceElement[], next: SourceElement[]): Growth[] | null {
  const members = new Map(next.filter((element) => element.kind === 'class').flatMap((element) => element.members).map((member) => [member.id, member]));
  const growths: Growth[] = [];
  for (const member of old.flatMap((element) => element.members)) {
    const now = members.get(member.id);
    if (!now || squeeze(now.text) === squeeze(member.text)) continue;
    const growth = findGrowth(member, now);
    if (!growth) return null;
    growths.push(growth);
  }
  return growths;
}

/** Puts the new parameters into the member, whose own are still the ones of the old render; null when they were edited. */
function growMember(source: string, { id, from, text }: Growth): string | null {
  const member = readElements(source).flatMap((element) => element.members).find((each) => each.id === id);
  const own = member ? readParameters(member) : null;
  if (!member || !own || own.list.join() !== from.join()) return null;
  return source.slice(0, member.start + own.start) + text + source.slice(member.start + own.end);
}

/** The class members `after` has and `before` lacks, each with the ids of the members in front of it; null when anything but `growths` differs. */
function findAdditions(before: string, after: string, growths: Growth[]): Addition[] | null {
  const [old, next] = [readElements(before), readElements(after)];
  const known = new Set(old.flatMap((element) => element.members).map((member) => member.id));
  const additions = next.flatMap((element) =>
    element.kind === 'class'
      ? element.members.flatMap((member, index) => (known.has(member.id) ? [] : [{ classId: element.id, member, before: element.members.slice(0, index).map((each) => each.id) }]))
      : [],
  );
  const grown = new Set(growths.map((growth) => growth.id));
  const rest = (source: string, elements: SourceElement[], without: SourceMember[]): string =>
    reduce(source, elements, [...without, ...elements.flatMap((element) => element.members).filter((member) => grown.has(member.id))]);
  return rest(before, old, []) === rest(after, next, additions.map((addition) => addition.member)) ? additions : null;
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
 * follows in the render, the new parameters of a method or constructor, and the imports they need. Null when the render
 * changed anything else, when the file lacks the class, has the member already or other parameters, or when a name an import
 * binds means something else there.
 */
export function addToEdited(edited: string, before: string, after: string): string | null {
  if (syntaxErrors(edited).length > 0) return null;
  const growths = findGrowths(readElements(before), readElements(after));
  const additions = growths && findAdditions(before, after, growths);
  const [old, next, own] = [readBindings(before), readBindings(after), readBindings(edited)];
  // Only named imports are put in below, so a render with another form is left to a person.
  if (growths === null || additions === null || old.hasOthers || next.hasOthers) return null;

  let result = edited;
  for (const growth of growths) {
    const grown = growMember(result, growth);
    if (grown === null) return null;
    result = grown;
  }
  for (const addition of additions) {
    const inserted = insertMember(result, addition);
    if (inserted === null) return null;
    result = inserted;
  }

  const names = readTopLevelNames(edited);
  const text = [...additions.map((addition) => addition.member.text), ...growths.map((growth) => growth.text)].join('\n');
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
