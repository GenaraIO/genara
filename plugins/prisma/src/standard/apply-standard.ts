import { type AppUnit, type DatabaseFile, inUnit, optionsFor, type PluginContext, referenceOf, resolveDataType, type ResolvedEndpoint, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { listServiceFiles } from '../service-files.js';
import { planMethod, type StandardMethod } from './plan.js';
import { writeStandardMethods, type Client, type Outcome } from './render.js';

/** The database files an app reaches, each with the client its services hold for it. */
export type StandardSource = { file: DatabaseFile; client: Client };

const TITLE = '## Written methods';

/** Whether this app gets its standard methods; its schema then makes ids that sort by creation, the order of a list. */
export const readStandardMethods = (ctx: PluginContext, unit: AppUnit): boolean => optionsFor(ctx, referenceOf(ctx, 'genara/prisma'), unit).standardMethods === true;

/** Prisma's uuid() is random; version 7 starts with the time and counts within a millisecond. */
export const sortIds = (schema: string): string => schema.replaceAll(' @id @default(uuid())', ' @id @default(uuid(7))');

const formatRoute = (endpoint: ResolvedEndpoint): string => `${endpoint.method} /${endpoint.path.map((segment) => ('text' in segment ? segment.text : `:${segment.param}`)).join('/')}`;

// The line genara/nestjs writes into a method nobody has filled.
const buildPlaceholder = (endpoint: ResolvedEndpoint): string => `throw new Error(${TYPESCRIPT.stringLiteral(`${formatRoute(endpoint)} is not implemented`)});`;

type FileOutcome = { path: string; written: Outcome['written']; open: string[] };

const NOTE = `${TITLE}

The methods that only create, list, get, update or delete the rows of a table are written; the list of endpoints says where.
An unknown id, in the path or in the body, answers 404. A list is sorted by \`created_at\` where the table has it, then by
the id, which is by creation too; a page has 20 entries without a \`limit\`. They know what the model says and no other
rule: put yours into them, a pull keeps your edits. What is listed one by one below is yours to write and says
\`is not implemented\` until then.
`;

/** The fields a caller has to send to each create: a method that sets one itself does not take it out of the body. */
export function describeCreates(methods: StandardMethod[]): string {
  const lines = methods.flatMap((method) => (method.kind === 'create' && method.required.length > 0 ? [`- \`${formatRoute(method.endpoint)}\`: ${method.required.map((name) => `\`${name}\``).join(', ')}`] : []));
  if (lines.length === 0) return '';
  return `
The caller has to send these fields to a create, even one its method then sets itself. Such a field belongs out of the
body: \`readonly\` at the field of the resource in the model file, or no field of the body's data type.

${lines.join('\n')}
`;
}

/** The endpoints of genara/nestjs, one by one only where there is something to write: a long README is not read. */
export function shortenEndpoints(section: string, outcomes: FileOutcome[]): string {
  const complete: string[] = [];
  let next = section;
  for (const { path, written, open } of outcomes) {
    const title = `\`${path}\``;
    const start = next.split('\n').indexOf(title);
    if (written.length === 0 || start === -1) continue;
    const lines = next.split('\n');
    const found = lines.findIndex((line, index) => index > start && line.startsWith('`src/'));
    const end = found === -1 ? lines.length : found;
    const left = lines.slice(start + 1, end).filter((line) => line.startsWith('- ') && !written.some(({ name }) => line.includes(`\`${name}(`)));
    const values = open.filter((name) => !left.some((line) => line.includes(`\`${name}(`))).map((name) => `- \`${name}(row)\`: what the answer holds and the row does not`);
    const own = [...left, ...values];
    if (own.length === 0) complete.push(path);
    const block = own.length === 0 ? [] : [`${title}: ${written.map(({ kind }) => kind).join(', ')} ${written.length === 1 ? 'is' : 'are'} written`, '', ...own, ''];
    next = [...lines.slice(0, start), ...block, ...lines.slice(end)].join('\n');
  }
  if (complete.length === 0) return next;
  return `${next.trimEnd()}\n\nComplete, every endpoint is written: ${complete.map((path) => `\`${path}\``).join(', ')}\n`;
}

/** Writes the methods of the service classes that only do to a table what method and path of their endpoint say. */
export async function applyStandardMethods(ctx: PluginContext, unit: AppUnit, sources: StandardSource[]): Promise<void> {
  if (!readStandardMethods(ctx, unit) || unit.grouped) return;
  const spec = ctx.specData;
  const serviceId = unit.serviceIds[0]!;
  const service = spec.services[serviceId];
  if (!service) return;
  const endpoints = resolveServiceEndpoints(spec, serviceId);
  const plans = sources.map(({ file, client }) => ({
    client,
    methods: endpoints.flatMap((endpoint) => planMethod(spec, file.databaseIds, endpoint, (id) => resolveDataType(spec, id)) ?? []),
  }));

  const outcomes: FileOutcome[] = [];
  for (const path of await listServiceFiles(ctx, unit, service.name)) {
    const source = await ctx.workspace.read(path);
    // Only a class in a folder of its own has a typed method per endpoint.
    if (source === null || !path.slice(inUnit(unit, 'src/').length).includes('/')) continue;
    const outcome: FileOutcome = { path: path.slice(inUnit(unit, '').length), written: [], open: [] };
    let next = source;
    for (const { client, methods } of plans) {
      const result = writeStandardMethods(next, methods, client, ({ endpoint }) => buildPlaceholder(endpoint));
      next = result.source;
      outcome.written.push(...result.written);
      outcome.open = result.open;
    }
    if (next !== source) await ctx.workspace.write(path, next);
    outcomes.push(outcome);
  }

  const [written, open] = [outcomes.flatMap((outcome) => outcome.written).length, outcomes.flatMap((outcome) => outcome.open).length];
  if (written === 0) return;
  ctx.log('info', `${inUnit(unit, 'src')}: ${written} standard methods are written (create, list, get, update, delete), ${open === 0 ? 'none is' : `${open} ${open === 1 ? 'is' : 'are'}`} yours to write; ${inUnit(unit, 'README.md')} names them`);
  const readmePath = inUnit(unit, 'README.md');
  const readme = await ctx.workspace.read(readmePath);
  if (readme === null || readme.includes(TITLE)) return;
  const at = readme.indexOf('## Endpoints');
  const note = NOTE + describeCreates(plans.flatMap(({ methods }) => methods));
  await ctx.workspace.write(readmePath, at === -1 ? `${readme.trimEnd()}\n\n${note}` : `${readme.slice(0, at)}${note}\n${shortenEndpoints(readme.slice(at), outcomes)}`);
}
