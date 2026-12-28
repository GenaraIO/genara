import { type AppUnit, type DatabaseFile, inUnit, type PluginContext, resolveDataType, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { buildWayUp, listServiceFiles } from '../service-files.js';
import { nameHandlers } from './handlers.js';
import { planMethod } from './plan.js';
import { listOpenMethods, writeStandardMethods, type Client, type Outcome } from './render.js';

/** The database files an app reaches, each with the client its services hold for it. */
export type StandardSource = { file: DatabaseFile; client: Client };

/** Prisma's uuid() is random; version 7 starts with the time and counts within a millisecond, so ids sort by creation, the order of a list. */
export const sortIds = (schema: string): string => schema.replaceAll(' @id @default(uuid())', ' @id @default(uuid(7))');

type FileOutcome = { path: string; written: Outcome['written']; open: string[] };

/** The written methods the model connects with others, each with its calls: when to call them, and with what, no table says. */
export const listLeftOut = (outcomes: FileOutcome[]): string[] =>
  outcomes.flatMap(({ written }) => written.flatMap(({ name, calls }) => (calls ? [`${name} (${calls.join(', ')})`] : [])));

/** Writes the methods of the service classes that only do to a table what method and path of their endpoint say. */
export async function applyStandardMethods(ctx: PluginContext, unit: AppUnit, sources: StandardSource[]): Promise<void> {
  const spec = ctx.specData;
  const outcomes: FileOutcome[] = [];
  for (const serviceId of unit.serviceIds) {
    const service = spec.services[serviceId];
    if (!service) continue;
    const endpoints = resolveServiceEndpoints(spec, serviceId);
    const plans = sources
      .filter(({ file }) => file.services.some((member) => member.serviceId === serviceId))
      .map(({ file, client }) => ({ client, methods: endpoints.flatMap((endpoint) => planMethod(spec, file.databaseIds, endpoint, (id) => resolveDataType(spec, id)) ?? []) }));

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
      if (next !== source) await ctx.workspace.write(path, next);
      outcomes.push(outcome);
    }
  }

  const [written, open] = [outcomes.flatMap((outcome) => outcome.written).length, outcomes.flatMap((outcome) => outcome.open).length];
  if (written === 0) return;
  const src = inUnit(unit, 'src');
  ctx.log('info', `${src}: ${written} standard methods are written (create, list, get, update, delete)${open === 0 ? '' : `; ${open} empty ${open === 1 ? 'one in the service classes is' : 'ones in the service classes are'} yours to write`}`);
  const leftOut = listLeftOut(outcomes);
  if (leftOut.length > 0) ctx.log('info', `${src}: written without the calls the model connects them with, yours to add: ${leftOut.join('; ')}`);
}
