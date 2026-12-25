import { resolveDataType, resolveServiceEndpoints, type DatabaseFile, type PluginContext, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { listServiceFiles } from '../service-files.js';
import { inUnit, optionsFor, referenceOf, type Unit } from '../units.js';
import { planMethod } from './plan.js';
import { writeStandardMethods, type Client } from './render.js';

/** The database files an app reaches, each with the client its services hold for it. */
export type StandardSource = { file: DatabaseFile; client: Client };

const TITLE = '## Written methods';

/** Whether this app gets its standard methods; its schema then makes ids that sort by creation, the order of a list. */
export const readStandardMethods = (ctx: PluginContext, unit: Unit): boolean => optionsFor(ctx, referenceOf(ctx, 'genara/prisma'), unit).standardMethods === true;

/** Prisma's uuid() is random; version 7 starts with the time and counts within a millisecond. */
export const sortIds = (schema: string): string => schema.replaceAll(' @id @default(uuid())', ' @id @default(uuid(7))');

// The line genara/nestjs writes into a method nobody has filled.
const buildPlaceholder = (endpoint: ResolvedEndpoint): string =>
  `throw new Error(${TYPESCRIPT.stringLiteral(`${endpoint.method} /${endpoint.path.map((segment) => ('text' in segment ? segment.text : `:${segment.param}`)).join('/')} is not implemented`)});`;

type FileOutcome = { path: string; written: string[]; open: string[] };

const listMethods = (outcomes: FileOutcome[], part: 'written' | 'open'): string =>
  outcomes.filter((outcome) => outcome[part].length > 0).map((outcome) => `- \`${outcome.path}\`: ${outcome[part].map((name) => `\`${name}\``).join(', ')}`).join('\n');

function buildNote(outcomes: FileOutcome[]): string {
  const open = listMethods(outcomes, 'open');
  return `${TITLE}

These methods create, list, get, update and delete the rows of a table and are complete:

${listMethods(outcomes, 'written')}

An unknown id, in the path or in the body, answers 404. A list is sorted by \`created_at\` where the table has it, then by
the id, which is by creation too; a page has 20 entries without a \`limit\`. They know what the model says and no other
rule: put yours into them, a pull keeps your edits.
${open ? `\nYours to write, each says \`is not implemented\` until then:\n\n${open}\n` : ''}`;
}

/** Writes the methods of the service classes that only do to a table what method and path of their endpoint say. */
export async function applyStandardMethods(ctx: PluginContext, unit: Unit, sources: StandardSource[]): Promise<void> {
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
  const note = buildNote(outcomes);
  await ctx.workspace.write(readmePath, at === -1 ? `${readme.trimEnd()}\n\n${note}` : `${readme.slice(0, at)}${note}\n${readme.slice(at)}`);
}
