import { buildAppUnits, HELPERS, listServedEvents, listServiceBrokers, listUnservedEvents, type PluginContext, type ResolvedDataType, type ServiceBroker } from '@genara-io/plugin-sdk';
import { breakCircles, type ClosingCall, listTargets } from './call-plan.js';
import { type Calls, planCalls, resolvePayload } from './calls.js';
import { listFunctions } from './functions.js';
import type { RoutePlan } from './routes.js';
import { collectParameterModels } from './schemas.js';
import type { ServiceClient } from './service-clients.js';
import type { Spec } from './spec.js';
import { readTyping } from './values.js';

const OWN_ID = 'genara/fastapi';

/** What the connections make of a service: its calls, and what these add to the rest of the app. */
export type AppCalls = {
  calls: Calls;
  closing: ClosingCall[];
  /** The app sends or receives an event over a broker whose plugin writes a client. */
  hasEvents: boolean;
  /** The data types of its functions and events. */
  types: string[];
  /** The events of the service no plugin writes a client for, by id. */
  unserved: string[];
  /** The variables the clients of the brokers read. */
  variables: string[];
};

/** The plugin of a broker writes its client into the app of a service where it finds the folder this plugin writes. */
function findBrokers(ctx: PluginContext, serviceId: string): ServiceBroker[] {
  const unit = buildAppUnits(ctx).find(({ serviceIds }) => serviceIds.includes(serviceId));
  return unit?.dir === `services/${ctx.specData.services[serviceId]!.name}` ? listServiceBrokers(ctx, [serviceId], OWN_ID) : [];
}

const listOwnKeys = ({ callees }: Calls): string[] => [...callees].filter(([, { kind }]) => kind !== 'method').map(([key]) => key);

export function planAppCalls(ctx: PluginContext, spec: Spec, serviceId: string, routes: RoutePlan[], clients: ServiceClient[]): AppCalls {
  const model = ctx.specData;
  const brokers = findBrokers(ctx, serviceId);
  const events = [...new Set(brokers.flatMap(({ published, consumed }) => [...published, ...consumed]))];
  const functions = listFunctions(model, serviceId);
  const { targets, closing } = breakCircles(model, listTargets(model), listServedEvents(ctx));
  const typing = readTyping(spec, ctx.plugins.all().map(({ manifest }) => manifest), collectParameterModels(spec, serviceId, clients.flatMap(({ called }) => called)));
  const calls = planCalls({ spec: model, typing, targets, routes, functions, clients, brokers });
  const types: (ResolvedDataType | undefined)[] = [...functions.flatMap(({ input, output }) => [input, output]), ...events.sort().map((id) => resolvePayload(model, id))];
  return {
    calls,
    closing,
    hasEvents: brokers.length > 0,
    types: types.flatMap((type) => (type && !type.isPredefined ? [type.id] : [])),
    unserved: listUnservedEvents(ctx, [serviceId], OWN_ID),
    variables: [...new Set(brokers.flatMap(({ variables }) => variables))],
  };
}

/** Says which connections no line stands for, and which variables the model lacks. */
export function reportCalls(ctx: PluginContext, serviceId: string, { calls, closing, unserved, variables }: AppCalls): void {
  const { services, functions, endpoints, events, variables: known, variableServiceAssociations } = ctx.specData;
  const { name } = services[serviceId]!;
  const own = new Set(listOwnKeys(calls));

  const unservedNames = unserved.map((id) => `"${events?.[id]?.name}"`).sort();
  if (unservedNames.length > 0) ctx.log('warn', `${name}: no code sends or receives the event ${unservedNames.join(', ')}: choose a plugin with a client for FastAPI on the event, such as genara/kafka or genara/nats`);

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
