import { type AppUnit, type DatabaseFile, HELPERS, inUnit, type PluginContext, resolveDataType, type ResolvedEndpoint, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { buildWayUp, listServiceFiles } from '../service-files.js';
import { nameHandlers } from './handlers.js';
import { planMethod, type StandardMethod } from './plan.js';
import { listCalls, listOpenMethods, writeStandardMethods, type Client, type Outcome } from './render.js';

/** The database files an app reaches, each with the client its services hold for it. */
export type StandardSource = { file: DatabaseFile; client: Client };

const TITLE = '## Written methods';

/** Prisma's uuid() is random; version 7 starts with the time and counts within a millisecond, so ids sort by creation, the order of a list. */
export const sortIds = (schema: string): string => schema.replaceAll(' @id @default(uuid())', ' @id @default(uuid(7))');

const formatRoute = (endpoint: ResolvedEndpoint, prefix = ''): string => `${endpoint.method} ${prefix}/${endpoint.path.map((segment) => ('text' in segment ? segment.text : `:${segment.param}`)).join('/')}`;

type FileOutcome = { path: string; written: Outcome['written']; open: string[] };

const buildNote = (hasCalls: boolean): string => `${TITLE}

The methods that only create, list, get, update or delete the rows of a table are written; the list of endpoints says where.
An unknown id, in the path or in the body, answers 404. A list is sorted by \`created_at\` where the table has it, then by
the id, which is by creation too; a page has 20 entries without a \`limit\`. They know what the model says and no other
rule: put yours into them, a pull keeps your edits. What is listed one by one below is yours to write and is an empty
method until then${hasCalls ? ', or one that only makes its calls' : ''}.
`;

/** The fields a caller has to send to each create: a method that sets one itself does not take it out of the body. */
export function describeCreates(methods: StandardMethod[], prefixOf: (endpoint: ResolvedEndpoint) => string = () => ''): string {
  const lines = methods.flatMap((method) => (method.kind === 'create' && method.required.length > 0 ? [`- \`${formatRoute(method.endpoint, prefixOf(method.endpoint))}\`: ${method.required.map((name) => `\`${name}\``).join(', ')}`] : []));
  if (lines.length === 0) return '';
  return `
The caller has to send these fields to a create, even one its method then sets itself. Such a field belongs out of the
body: \`readonly\` at the field of the resource in the model file, or no field of the body's data type.

${lines.join('\n')}
`;
}

/** The written methods the model connects with others: when to call them, and with what, no table says. */
export function describeLeftOut(outcomes: FileOutcome[]): string {
  const lines = outcomes.flatMap(({ path, written }) => written.flatMap(({ name, calls }) => (calls ? [`- \`${name}\` in \`${path}\`: ${calls.map((call) => `\`${call}\``).join(', ')}`] : [])));
  if (lines.length === 0) return '';
  return `
These written methods only work on their table. The model connects them with calls that are not in them, yours to add; the
class already holds what they call:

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
  const spec = ctx.specData;
  const outcomes: FileOutcome[] = [];
  const planned: StandardMethod[] = [];
  let hasCalls = false;
  const prefixes = new Map<string, string>();
  for (const serviceId of unit.serviceIds) {
    const service = spec.services[serviceId];
    if (!service) continue;
    const endpoints = resolveServiceEndpoints(spec, serviceId);
    // The routes of a workload start with the name of their service.
    for (const endpoint of endpoints) prefixes.set(endpoint.id, unit.grouped ? `/${HELPERS.kebab(service.name)}` : '');
    const plans = sources
      .filter(({ file }) => file.services.some((member) => member.serviceId === serviceId))
      .map(({ file, client }) => ({ client, methods: endpoints.flatMap((endpoint) => planMethod(spec, file.databaseIds, endpoint, (id) => resolveDataType(spec, id)) ?? []) }));
    planned.push(...plans.flatMap(({ methods }) => methods));

    const files = new Map<string, string>();
    const controllers = new Map<string, string>();
    for (const path of await listServiceFiles(ctx, unit, service.name)) {
      files.set(path, (await ctx.workspace.read(path)) ?? '');
      controllers.set(path, (await ctx.workspace.read(path.replace('.service.ts', '.controller.ts'))) ?? '');
    }
    const handlers = nameHandlers(endpoints, files, controllers);
    for (const [path, source] of files) {
      const outcome: FileOutcome = { path: path.slice(inUnit(unit, '').length), written: [], open: listOpenMethods(source).map((member) => member.name) };
      let next = source;
      for (const { client, methods } of plans) {
        const result = writeStandardMethods(next, methods, client, ({ endpoint }) => handlers.get(path)?.get(endpoint.id), buildWayUp(unit, path));
        next = result.source;
        outcome.written.push(...result.written);
        outcome.open = result.open;
      }
      hasCalls ||= listOpenMethods(next).some((method) => listCalls(method).length > 0);
      if (next !== source) await ctx.workspace.write(path, next);
      outcomes.push(outcome);
    }
  }

  const [written, open] = [outcomes.flatMap((outcome) => outcome.written).length, outcomes.flatMap((outcome) => outcome.open).length];
  if (written === 0) return;
  ctx.log('info', `${inUnit(unit, 'src')}: ${written} standard methods are written (create, list, get, update, delete), ${open === 0 ? 'none is' : `${open} ${open === 1 ? 'is' : 'are'}`} yours to write; ${inUnit(unit, 'README.md')} names them`);
  const leftOut = outcomes.flatMap((outcome) => outcome.written).filter(({ calls }) => calls).length;
  if (leftOut > 0) ctx.log('info', `${inUnit(unit, 'src')}: ${leftOut} of them ${leftOut === 1 ? 'does' : 'do'} not make the calls the model connects ${leftOut === 1 ? 'it' : 'them'} with; ${inUnit(unit, 'README.md')} names the calls`);
  const readmePath = inUnit(unit, 'README.md');
  const readme = await ctx.workspace.read(readmePath);
  if (readme === null || readme.includes(TITLE)) return;
  const at = readme.indexOf('## Endpoints');
  const note = buildNote(hasCalls) + describeCreates(planned, (endpoint) => prefixes.get(endpoint.id) ?? '') + describeLeftOut(outcomes);
  await ctx.workspace.write(readmePath, at === -1 ? `${readme.trimEnd()}\n\n${note}` : `${readme.slice(0, at)}${note}\n${shortenEndpoints(readme.slice(at), outcomes)}`);
}
