import { HELPERS, mergeImports, readElements, readImports, withImports } from '@genara-io/plugin-sdk';
import { buildModelName } from '../sqlite/plan.js';
import type { Answer, Pair, Reference, StandardMethod } from './plan.js';

/** The client of a service: the property that holds it and the module of its model types, seen from the folder of a resource. */
export type Client = { field: string; models: string };

/** What was written into one service class, and what is still to do there. */
export type Outcome = { source: string; written: string[]; open: string[] };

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

const buildData = (body: Pair[]): string[] => ['data: {', ...indent(body.map((pair) => `${pair.column}: ${pair.write},`)), '},'];

const checkName = (method: StandardMethod & { answer: Answer }): string => `check${typeOf(method.answer.type)}References`;

function buildBody(method: StandardMethod, client: Client, id: string): string[] {
  const model = modelOf(client, method.table.name);
  const where = method.key === id ? `where: { ${id} }` : `where: { ${method.key}: ${id} }`;
  if (method.kind === 'delete') return [`await ${model}.delete({ ${where} });`];
  if (method.kind === 'get') {
    return [`const row = await ${model}.findUnique({ ${where} });`, 'if (!row) throw new NotFoundException();', `return ${buildAnswer(method.answer, 'row')};`];
  }
  if (method.kind === 'create' || method.kind === 'update') {
    return [
      ...(method.references.length > 0 ? [`await this.${checkName(method)}(body);`] : []),
      `const row = await ${model}.${method.kind}({`,
      ...indent([...(method.kind === 'update' ? [`${where},`] : []), ...buildData(method.body)]),
      '});',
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
    `private async compute${name}(row: ${rowType(table)}): Promise<Pick<${name}, ${answer.computed.map((field) => `'${field}'`).join(' | ')}>> {`,
    `  throw new Error('${answer.computed.map((field) => `${name}.${field}`).join(', ')} is not implemented');`,
    '}',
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

/**
 * The service class of a resource with its standard methods written: each stands where genara/nestjs left the line that it is
 * not implemented. Helpers for them follow the methods. `open` names the methods and values that are still to be written.
 */
export function writeStandardMethods(source: string, methods: StandardMethod[], client: Client, placeholderOf: (method: StandardMethod) => string): Outcome {
  let next = source;
  const done: StandardMethod[] = [];
  const written: string[] = [];
  for (const method of methods) {
    const owner = readElements(next).flatMap((element) => element.members).find((member) => member.text.includes(placeholderOf(method)));
    // One type is taken from one table only.
    const isTaken = method.kind !== 'delete' && done.some((other) => other.kind !== 'delete' && other.answer.type === method.answer.type && other.table.name !== method.table.name);
    if (!owner || isTaken) continue;
    // The first parameter, which is the one of the path.
    const id = /\(\s*(\w+)\s*:/.exec(owner.text)?.[1] ?? 'id';
    // A line of its own between two others, with its indentation.
    const text = owner.text.replace(`    ${placeholderOf(method)}`, () => indent(buildBody(method, client, id), '    ').join('\n'));
    next = next.slice(0, owner.start) + text + next.slice(owner.end);
    done.push(method);
    written.push(owner.name);
  }
  if (done.length === 0) return { source, written, open: listOpen(source) };

  const answers = uniqueBy(done.flatMap((method) => (method.kind === 'delete' ? [] : [{ answer: method.answer, table: method.table.name }])), ({ answer }) => answer.type);
  const checks = new Map<string, Reference[]>();
  for (const method of done) {
    if ((method.kind !== 'create' && method.kind !== 'update') || method.references.length === 0) continue;
    checks.set(checkName(method), uniqueBy([...(checks.get(checkName(method)) ?? []), ...method.references], (reference) => reference.field));
  }
  const mappers = answers.map(({ answer, table }) => ({ answer, lines: buildMapper(answer, table) }));
  const members = [...[...checks].map(([name, references]) => buildCheck(name, references, client)), ...mappers.filter(({ answer }) => answer.computed.length > 0).map(({ lines }) => lines)];
  const functions = mappers.filter(({ answer }) => answer.computed.length === 0).map(({ lines }) => lines);

  const brace = readElements(next).find((element) => element.kind === 'class')!.end - 1;
  const inside = members.map((lines) => `\n${indent(lines).join('\n')}\n`).join('');
  next = `${next.slice(0, brace)}${inside}${next.slice(brace).trimEnd()}\n${functions.map((lines) => `\n${lines.join('\n')}\n`).join('')}`;

  const imports = [
    ...(done.some((method) => method.kind === 'get') || checks.size > 0 ? [`import { NotFoundException } from '${NEST}';`] : []),
    ...answers.map(({ answer }) => `import type { ${typeOf(answer.type)} } from '../dto/${HELPERS.kebab(answer.type)}.dto';`),
    ...(answers.length > 0 ? [`import type { ${uniqueBy(answers, ({ table }) => table).map(({ table }) => rowType(table)).join(', ')} } from '${client.models}';`] : []),
  ];
  next = withImports(next, mergeImports(readImports(next), imports));
  return { source: next, written, open: listOpen(next) };
}

/** The members of a service class that still say they are not implemented. */
const listOpen = (source: string): string[] => readElements(source).flatMap((element) => element.members).filter((member) => member.text.includes("is not implemented'")).map((member) => member.name);
