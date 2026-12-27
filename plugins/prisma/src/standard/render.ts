import { HELPERS, mergeImports, readElements, readImports, type SourceMember, withImports } from '@genara-io/plugin-sdk';
import { buildModelName } from '../sqlite/plan.js';
import type { Answer, Reference, StandardMethod } from './plan.js';

/** The client of a service: the property that holds it and the module of its model types, seen from src. */
export type Client = { field: string; models: string };

/** What was written into one service class, a handler each with what it does, and the names of what is still to do there. */
export type Outcome = { source: string; written: { name: string; kind: StandardMethod['kind']; calls?: string[] }[]; open: string[] };

const NEST = '@nestjs/common';
// A list answers this many rows when the caller names no limit.
const PAGE_SIZE = 20;

const typeOf = (name: string): string => HELPERS.pascal(name);
const rowType = (table: string): string => `${buildModelName(table)}Model`;

/** The property of the client for a table: Prisma lowers the first letter of the model's name. */
const modelOf = (client: Client, table: string): string => {
  const model = buildModelName(table);
  return `this.${client.field}.${model[0]!.toLowerCase()}${model.slice(1)}`;
};

const indent = (lines: string[], by = '  '): string[] => lines.map((line) => (line === '' ? line : by + line));

/** Takes a row to its answer: a function, or a method when something has to be computed. */
const buildAnswer = (answer: Answer, row: string): string => (answer.computed.length > 0 ? `this.to${typeOf(answer.type)}(${row})` : `to${typeOf(answer.type)}(${row})`);

type Change = Extract<StandardMethod, { kind: 'create' | 'update' }>;

const isChange = (method: StandardMethod): method is Change => method.kind === 'create' || method.kind === 'update';

const inputOf = (method: Change): string => typeOf((method.endpoint.inputs.body ?? method.endpoint.inputs.form)!.name);

/** The columns a body fills. Apart from the method, so a new field merges where rules of one's own stand around the query. */
const buildReader = (method: Change): string[] => [
  `function from${inputOf(method)}(body: ${inputOf(method)}) {`,
  '  return {',
  ...indent(method.body.map((pair) => `${pair.column}: ${pair.write},`), '    '),
  '  };',
  '}',
];

const checkName = (method: StandardMethod & { answer: Answer }): string => `check${typeOf(method.answer.type)}References`;

function buildBody(method: StandardMethod, client: Client, id: string): string[] {
  const model = modelOf(client, method.table.name);
  const where = method.key === id ? `where: { ${id} }` : `where: { ${method.key}: ${id} }`;
  if (method.kind === 'delete') return [`await ${model}.delete({ ${where} });`];
  if (method.kind === 'get') {
    return [`const row = await ${model}.findUnique({ ${where} });`, 'if (!row) throw new NotFoundException();', `return ${buildAnswer(method.answer, 'row')};`];
  }
  if (isChange(method)) {
    return [
      ...(method.references.length > 0 ? [`await this.${checkName(method)}(body);`] : []),
      `const row = await ${model}.${method.kind}({ ${method.kind === 'update' ? `${where}, ` : ''}data: from${inputOf(method)}(body) });`,
      `return ${buildAnswer(method.answer, 'row')};`,
    ];
  }
  const { filters, hasLimit, hasOffset, isPage, order, answer } = method;
  const range = [...(hasLimit ? [isPage ? `limit = ${PAGE_SIZE}` : 'limit'] : []), ...(hasOffset ? ['offset'] : [])];
  const mapped = answer.computed.length > 0 ? `await Promise.all(rows.map((row) => ${buildAnswer(answer, 'row')}))` : `rows.map(${`to${typeOf(answer.type)}`})`;
  return [
    ...(range.length > 0 ? [`const { ${range.join(', ')} } = query;`] : []),
    ...(filters.length > 0 ? ['const where = {', ...indent(filters.map((pair) => `${pair.column}: ${pair.filter},`)), '};'] : []),
    `const rows = await ${model}.findMany({`,
    ...indent([
      ...(filters.length > 0 ? ['where,'] : []),
      `orderBy: [${order.map((column) => `{ ${column}: 'asc' }`).join(', ')}],`,
      ...(hasOffset ? ['skip: offset,'] : []),
      ...(hasLimit ? ['take: limit,'] : []),
    ]),
    '});',
    ...(isPage ? ['return {', `  items: ${mapped},`, `  total: await ${model}.count(${filters.length > 0 ? '{ where }' : ''}),`, '};'] : [`return ${mapped};`]),
  ];
}

/** The row as an answer. A field per line, so a new one merges into a file that was edited. */
function buildMapper(answer: Answer, table: string): string[] {
  const name = typeOf(answer.type);
  const fields = answer.pairs.map((pair) => `${pair.field}: ${pair.read},`);
  if (answer.computed.length === 0) return [`function to${name}(row: ${rowType(table)}): ${name} {`, '  return {', ...indent(fields, '    '), '  };', '}'];
  return [
    `private async to${name}(row: ${rowType(table)}): Promise<${name}> {`,
    '  return {',
    ...indent([...fields, `...(await this.compute${name}(row)),`], '    '),
    '  };',
    '}',
    '',
    '/** What the answer holds and the row does not. */',
    `private async compute${name}(row: ${rowType(table)}): Promise<Pick<${name}, ${answer.computed.map((field) => `'${field}'`).join(' | ')}>> {}`,
  ];
}

function buildCheck(name: string, references: Reference[], client: Client): string[] {
  return [
    '/** An id in the body that no row has answers 404. */',
    `private async ${name}(body: { ${references.map(({ field }) => `${field}?: string | null`).join('; ')} }): Promise<void> {`,
    ...references.flatMap(({ field, table, column }) => [
      `  if (body.${field} && !(await ${modelOf(client, table)}.findUnique({ where: { ${column}: body.${field} } }))) {`,
      `    throw new NotFoundException(\`${field}: \${body.${field}} does not exist\`);`,
      '  }',
    ]),
    '}',
  ];
}

const uniqueBy = <T>(items: T[], key: (item: T) => string): T[] => [...new Map(items.map((item) => [key(item), item])).values()];

// A method without a body, as genara/nestjs leaves it: braces at its end with nothing between them but the calls it writes,
// a line each such as `await this.orders.getOrder(id);`. A call of the Prisma client has one name more and does not match.
const UNWRITTEN_BODY = /\{\s*(?:await this\.(?:[\w$]+\.)?[\w$]+\(.*\);\s*)*\}$/;

// The name of what such a line calls: `orders.getOrder` of the example above.
const CALL = /await this\.((?:[\w$]+\.)?[\w$]+)\(/g;

/** What the body of an unwritten method calls, as genara/nestjs reads it off the connections. */
export const listCalls = (method: SourceMember): string[] => [...(UNWRITTEN_BODY.exec(method.text)?.[0] ?? '').matchAll(CALL)].map((call) => call[1]!);

/** The methods of the service classes in a file that nobody has written yet. */
export const listOpenMethods = (source: string): SourceMember[] =>
  readElements(source).flatMap((element) => element.members).filter((member) => member.kind === 'method' && UNWRITTEN_BODY.test(member.text));

/**
 * The service class of a resource with its standard methods written: each fills the open one genara/nestjs left under the name
 * `nameOf` finds and takes the place of its calls, which stand for a body nobody knows; `written` names them. Helpers follow
 * the methods. `open` names the methods and values that are still to be written.
 * `up` leads from the folder of the file to src.
 */
export function writeStandardMethods(source: string, methods: StandardMethod[], client: Client, nameOf: (method: StandardMethod) => string | undefined, up = '..'): Outcome {
  let next = source;
  const done: StandardMethod[] = [];
  const written: Outcome['written'] = [];
  for (const method of methods) {
    const name = nameOf(method);
    const owner = listOpenMethods(next).find((member) => member.name === name);
    // One type is taken from one table only.
    const others = done.filter((other) => other.table.name !== method.table.name);
    const isTaken = method.kind !== 'delete' && others.some((other) => (other.kind !== 'delete' && other.answer.type === method.answer.type) || (isChange(other) && isChange(method) && inputOf(other) === inputOf(method)));
    if (!owner || isTaken) continue;
    // The first parameter, which is the one of the path.
    const id = /\(\s*(\w+)\s*:/.exec(owner.text)?.[1] ?? 'id';
    const text = owner.text.replace(UNWRITTEN_BODY, () => `{\n${indent(buildBody(method, client, id), '    ').join('\n')}\n  }`);
    next = next.slice(0, owner.start) + text + next.slice(owner.end);
    done.push(method);
    const calls = listCalls(owner);
    written.push({ name: owner.name, kind: method.kind, ...(calls.length > 0 ? { calls } : {}) });
  }
  if (done.length === 0) return { source, written, open: listOpen(source) };

  const answers = uniqueBy(done.flatMap((method) => (method.kind === 'delete' ? [] : [{ answer: method.answer, table: method.table.name }])), ({ answer }) => answer.type);
  const checks = new Map<string, Reference[]>();
  for (const method of done) {
    if (!isChange(method) || method.references.length === 0) continue;
    checks.set(checkName(method), uniqueBy([...(checks.get(checkName(method)) ?? []), ...method.references], (reference) => reference.field));
  }
  const mappers = answers.map(({ answer, table }) => ({ answer, lines: buildMapper(answer, table) }));
  const members = [...[...checks].map(([name, references]) => buildCheck(name, references, client)), ...mappers.filter(({ answer }) => answer.computed.length > 0).map(({ lines }) => lines)];
  const functions = [...uniqueBy(done.filter(isChange), inputOf).map(buildReader), ...mappers.filter(({ answer }) => answer.computed.length === 0).map(({ lines }) => lines)];

  const brace = readElements(next).find((element) => element.kind === 'class')!.end - 1;
  const inside = members.map((lines) => `\n${indent(lines).join('\n')}\n`).join('');
  next = `${next.slice(0, brace)}${inside}${next.slice(brace).trimEnd()}\n${functions.map((lines) => `\n${lines.join('\n')}\n`).join('')}`;

  const imports = [
    ...(done.some((method) => method.kind === 'get') || checks.size > 0 ? [`import { NotFoundException } from '${NEST}';`] : []),
    ...answers.map(({ answer }) => `import type { ${typeOf(answer.type)} } from '${up}/dto/${HELPERS.kebab(answer.type)}.dto';`),
    ...(answers.length > 0 ? [`import type { ${uniqueBy(answers, ({ table }) => table).map(({ table }) => rowType(table)).join(', ')} } from '${up}/${client.models}';`] : []),
  ];
  next = withImports(next, mergeImports(readImports(next), imports));
  return { source: next, written, open: listOpen(next) };
}

const listOpen = (source: string): string[] => listOpenMethods(source).map((member) => member.name);
