import ts from 'typescript';
import { sha256 } from '../util/hash.js';

export type ElementKind =
  | 'import'
  | 'interface'
  | 'type'
  | 'class'
  | 'const'
  | 'enum'
  | 'function';

export type MemberKind = 'method' | 'property' | 'constructor' | 'getter' | 'setter';

export type SourceMember = {
  /** `class:Users/method:findAll` — unique inside the file, stable across renders. */
  id: string;
  kind: MemberKind;
  name: string;
  text: string;
  start: number;
  end: number;
  /** Decorator names without arguments, e.g. `Get`, `UseGuards`. */
  decorators: string[];
};

export type SourceElement = {
  /** `kind:name` — what the merge matches on. */
  id: string;
  kind: ElementKind;
  name: string;
  text: string;
  /** Excludes leading trivia, so a comment the user wrote above stays theirs. */
  start: number;
  end: number;
  /** Only for classes and interfaces; empty otherwise. */
  members: SourceMember[];
  decorators: string[];
};

// Line endings differ between what the template writes and what an editor saves; hashing the raw
// text would report a conflict for a file nobody touched.
const normalise = (text: string): string => text.replace(/\r\n/g, '\n').trimEnd();

export const hashElement = (text: string): string => sha256(normalise(text));

const decoratorNames = (node: ts.Node, source: ts.SourceFile): string[] => {
  if (!ts.canHaveDecorators(node)) return [];

  return (ts.getDecorators(node) ?? []).map((decorator) => {
    const expression = ts.isCallExpression(decorator.expression)
      ? decorator.expression.expression
      : decorator.expression;
    return expression.getText(source);
  });
};

const memberName = (member: ts.ClassElement | ts.TypeElement, source: ts.SourceFile): string => {
  if (ts.isConstructorDeclaration(member)) return 'constructor';
  return member.name ? member.name.getText(source) : '<anonymous>';
};

const memberKind = (member: ts.Node): MemberKind | null => {
  if (ts.isConstructorDeclaration(member)) return 'constructor';
  if (ts.isMethodDeclaration(member) || ts.isMethodSignature(member)) return 'method';
  if (ts.isGetAccessorDeclaration(member)) return 'getter';
  if (ts.isSetAccessorDeclaration(member)) return 'setter';
  if (ts.isPropertyDeclaration(member) || ts.isPropertySignature(member)) return 'property';
  return null;
};

function readMembers(
  node: ts.Node,
  source: ts.SourceFile,
  ownerId: string,
  text: string,
): SourceMember[] {
  const container =
    ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) ? node.members : undefined;
  if (!container) return [];

  const members: SourceMember[] = [];
  for (const member of container) {
    const kind = memberKind(member);
    if (!kind) continue;

    const name = memberName(member as ts.ClassElement, source);
    const start = member.getStart(source);
    const end = member.getEnd();

    members.push({
      id: `${ownerId}/${kind}:${name}`,
      kind,
      name,
      text: text.slice(start, end),
      start,
      end,
      decorators: decoratorNames(member, source),
    });
  }

  return members;
}

const nameOf = (statement: ts.Statement, source: ts.SourceFile): [ElementKind, string] | null => {
  if (ts.isImportDeclaration(statement)) {
    return ['import', statement.moduleSpecifier.getText(source).replace(/['"]/g, '')];
  }
  if (ts.isInterfaceDeclaration(statement)) return ['interface', statement.name.text];
  if (ts.isTypeAliasDeclaration(statement)) return ['type', statement.name.text];
  if (ts.isEnumDeclaration(statement)) return ['enum', statement.name.text];
  if (ts.isClassDeclaration(statement) && statement.name) return ['class', statement.name.text];
  if (ts.isFunctionDeclaration(statement) && statement.name) {
    return ['function', statement.name.text];
  }
  if (ts.isVariableStatement(statement)) {
    const declaration = statement.declarationList.declarations[0];
    if (declaration && ts.isIdentifier(declaration.name)) return ['const', declaration.name.text];
  }
  return null;
};

/**
 * Top-level declarations plus one level of members. Deeper nesting belongs to whoever wrote the
 * surrounding element — going further would make the generator an owner of statements inside a
 * method body, which is exactly the code the user is supposed to keep.
 */
export function readElements(source: string): SourceElement[] {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  const elements: SourceElement[] = [];

  for (const statement of file.statements) {
    const named = nameOf(statement, file);
    if (!named) continue;

    const [kind, name] = named;
    const start = statement.getStart(file);
    const end = statement.getEnd();
    const id = `${kind}:${name}`;

    elements.push({
      id,
      kind,
      name,
      text: source.slice(start, end),
      start,
      end,
      members: readMembers(statement, file, id, source),
      decorators: decoratorNames(statement, file),
    });
  }

  return elements;
}

export const elementsById = (elements: SourceElement[]): Map<string, SourceElement> =>
  new Map(elements.map((element) => [element.id, element]));

export const membersById = (elements: SourceElement[]): Map<string, SourceMember> =>
  new Map(elements.flatMap((element) => element.members).map((member) => [member.id, member]));

/** Syntactic errors only — enough to refuse writing a file the user could not compile. */
export function syntaxErrors(source: string): string[] {
  const file = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true);
  // The parser exposes its diagnostics only through this internal field; there is no public
  // API for "parse errors of a single file" without creating a full Program.
  const diagnostics = (file as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics;

  return (diagnostics ?? []).map((diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
    const position = diagnostic.start ?? 0;
    const { line } = file.getLineAndCharacterOfPosition(position);
    return `line ${line + 1}: ${message}`;
  });
}
