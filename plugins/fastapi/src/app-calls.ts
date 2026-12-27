import { buildAppUnits, eventSidesOf, HELPERS, inScope, type PluginContext, referenceOf, type ResolvedDataType } from '@genara-io/plugin-sdk';
import { breakCircles, type ClosingCall, listTargets } from './call-plan.js';
import { type Calls, findCallees, planCalls, resolvePayload } from './calls.js';
import { listFunctions } from './functions.js';
import type { RoutePlan } from './routes.js';
import { collectParameterModels } from './schemas.js';
import type { ServiceClient } from './service-clients.js';
import type { Spec } from './spec.js';
import { readTyping } from './values.js';

const KAFKA = 'genara/kafka';

/** The variables genara/kafka documents in .env-example and its client reads off the settings. */
const KAFKA_VARIABLES = ['KAFKA_BROKERS', 'KAFKA_CLIENT_ID', 'KAFKA_GROUP_ID', 'KAFKA_SSL'];

/** What the connections make of a service: its calls, and what these add to the rest of the app. */
export type AppCalls = {
  calls: Calls;
  closing: ClosingCall[];
  /** The app sends or receives an event and genara/kafka writes its client. */
  hasEvents: boolean;
  /** One of its handlers or functions calls something. */
  hasCalls: boolean;
  /** The data types of its functions and events. */
  types: string[];
  /** The variables the client of the events reads. */
  variables: string[];
};

/** genara/kafka writes its client into the app of a service in its scope, where it finds the folder this plugin writes. */
function findsKafka(ctx: PluginContext, serviceId: string): boolean {
  if (!ctx.plugins.has(KAFKA)) return false;
  const unit = buildAppUnits(ctx).find(({ serviceIds }) => serviceIds.includes(serviceId));
  return unit !== undefined && unit.dir === `services/${ctx.specData.services[serviceId]!.name}` && inScope(unit, referenceOf(ctx, KAFKA)?.serviceIds);
}

const listOwnKeys = ({ callees }: Calls): string[] => [...callees].filter(([, { kind }]) => kind !== 'method').map(([key]) => key);

export function planAppCalls(ctx: PluginContext, spec: Spec, serviceId: string, routes: RoutePlan[], clients: ServiceClient[]): AppCalls {
  const model = ctx.specData;
  const events = findsKafka(ctx, serviceId) ? [...eventSidesOf(model)].filter(([id, { senders, receivers }]) => model.events?.[id]?.name && (senders.has(serviceId) || receivers.has(serviceId))).map(([id]) => id) : [];
  const functions = listFunctions(model, serviceId);
  const { targets, closing } = breakCircles(model, listTargets(model), ctx.plugins.has(KAFKA));
  const typing = readTyping(spec, ctx.plugins.all().map(({ manifest }) => manifest), collectParameterModels(spec, serviceId, clients.flatMap(({ called }) => called)));
  const hasEvents = events.length > 0;
  const calls = planCalls({ spec: model, typing, targets, routes, functions, clients, hasEvents });
  const types: (ResolvedDataType | undefined)[] = [...functions.flatMap(({ input, output }) => [input, output]), ...events.sort().map((id) => resolvePayload(model, id))];
  return {
    calls,
    closing,
    hasEvents,
    hasCalls: listOwnKeys(calls).some((key) => findCallees(calls, key).length > 0),
    types: types.flatMap((type) => (type && !type.isPredefined ? [type.id] : [])),
    variables: hasEvents ? KAFKA_VARIABLES : [],
  };
}

/** Says which connections no line stands for, and which variables the model lacks. */
export function reportCalls(ctx: PluginContext, serviceId: string, { calls, closing, variables }: AppCalls): void {
  const { services, functions, endpoints, events, variables: known, variableServiceAssociations } = ctx.specData;
  const { name } = services[serviceId]!;
  const own = new Set(listOwnKeys(calls));

  const lost = [...own].flatMap((key) => (calls.targets.get(key) ?? []).filter((target) => target.startsWith('function:') && !calls.callees.has(target)));
  const lostNames = [...new Set(lost)].flatMap((key) => {
    const entry = functions?.[key.slice('function:'.length)];
    return entry ? [`"${entry.name}" of ${services[entry.serviceId]?.name}`] : [];
  });
  if (lostNames.length > 0) ctx.log('warn', `${name}: calls ${lostNames.sort().join(', ')}, which runs in another app: a function has no route, so no line stands for the call; connect an endpoint`);

  const describe = (key: string): string => {
    const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    if (kind === 'event') return `event "${events?.[id]?.name}"`;
    const entry = kind === 'function' ? functions?.[id] : endpoints[id];
    return `"${entry?.name}" of ${services[entry?.serviceId ?? '']?.name}`;
  };
  const circles = closing.filter(([caller, callee]) => own.has(caller.startsWith('event:') ? callee : caller)).map(([caller, callee]) => `${describe(caller)} -> ${describe(callee)}`);
  if (circles.length > 0) ctx.log('warn', `${name}: no line stands for ${circles.sort().join(', ')}: the call closes a circle that would never end; write it where a condition ends it`);

  const set = new Set(Object.values(variableServiceAssociations ?? {}).flatMap(({ serviceId: owner, variableId }) => (owner === serviceId && known?.[variableId] ? [HELPERS.constant(known[variableId].name)] : [])));
  const missing = variables.filter((key) => !set.has(key));
  if (missing.length > 0) ctx.log('warn', `${name}: starts only with ${missing.join(', ')}, which the model does not have; add these variables to it, for the brokers its events go through`);
}
