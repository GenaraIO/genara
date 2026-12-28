import { type AppUnit, buildAppUnits, listServedEvents, listServiceBrokers, listUnservedEvents, type PluginContext } from '@genara-io/plugin-sdk';
import { breakCircles, type ClosingCall, listTargets } from './call-plan.js';
import { buildClassCalls, type ClassCalls, findPayload, type Owner, planMethods } from './class-calls.js';
import { buildPublisher, renderEventHandlers } from './event-handlers.js';
import { INPUT, listFunctions, renderService } from './functions.js';
import { listHandlerParameters, type Spec } from './render';
import type { ServiceClient } from './service-clients';
import { listEndpointValues, listTypeValues } from './values.js';

/** What the connections make of a service: the calls in its controller, its other classes by path, and the data types those name. */
export type ServiceLinks = { controller: ClassCalls; files: [string, string][]; types: string[] };

const OWN_ID = 'genara/spring-boot';

export function planLinks(ctx: PluginContext, serviceId: string, packageName: string, prefix: string, clients: ServiceClient[]): ServiceLinks {
  const spec = ctx.specData as unknown as Spec;
  const { name } = spec.services[serviceId]!;
  const app = buildAppUnits(ctx).find(({ serviceIds }) => serviceIds.includes(serviceId))!;
  const brokers = listServiceBrokers(ctx, [serviceId], OWN_ID);
  const reached = app.grouped ? [] : brokers;
  const functions = listFunctions(spec, serviceId);
  const { targets, closing } = breakCircles(ctx.specData, listTargets(ctx.specData), listServedEvents(ctx));
  const controller: Owner = { className: `${prefix}Controller`, folder: 'web' };
  const service: Owner = { className: `${prefix}Service`, folder: 'service' };
  const publishers = reached.map((broker) => buildPublisher(spec, broker));
  const methods = planMethods(spec, serviceId, packageName, targets, { clients, controller, service, functions, publishers });

  const endpoints = Object.entries(spec.endpoints).filter(([, endpoint]) => endpoint.serviceId === serviceId);
  const files: [string, string][] = [];
  if (functions.length > 0) {
    const callers = functions.map(({ id, inputId }) => ({ key: `function:${id}`, values: inputId === undefined ? [] : listTypeValues(spec, inputId, INPUT, packageName), locals: [INPUT] }));
    files.push([`service/${service.className}.java`, renderService(spec, name, functions, packageName, service.className, buildClassCalls(spec, packageName, service, methods, callers))]);
  }
  files.push(...reached.flatMap((broker) => {
    const handlers = renderEventHandlers(spec, packageName, broker, methods);
    return handlers ? [handlers] : [];
  }));

  const events = [...new Set(brokers.flatMap(({ published, consumed }) => [...published, ...consumed]))];
  const unserved = listUnservedEvents(ctx, [serviceId], OWN_ID).map((id) => `"${ctx.specData.events?.[id]?.name}"`).sort();
  if (unserved.length > 0) ctx.log('warn', `${name}: no code sends or receives the event ${unserved.join(', ')}: choose a plugin with a client for Spring Boot on the event, such as genara/kafka or genara/nats`);
  reportLines(ctx, serviceId, app, app.grouped ? events : [], new Set([...endpoints.map(([id]) => `endpoint:${id}`), ...functions.map(({ id }) => `function:${id}`)]), targets, new Set(methods.callees.keys()), closing);
  return {
    controller: buildClassCalls(
      spec,
      packageName,
      controller,
      methods,
      endpoints.map(([id, endpoint]) => ({ key: `endpoint:${id}`, values: listEndpointValues(spec, endpoint, packageName), locals: listHandlerParameters(spec, endpoint, packageName).parameters.map(({ local }) => local) })),
    ),
    files,
    types: [...functions.flatMap(({ inputId, outputId }) => [inputId, outputId]), ...(app.grouped ? [] : events).map((id) => findPayload(spec, id))].filter((id) => id !== undefined),
  };
}

/** Names what has no line: calls and events in the app of a workload, calls to a function of another app, and those that close a circle. */
function reportLines(ctx: PluginContext, serviceId: string, app: AppUnit, unsent: string[], own: Set<string>, targets: Map<string, string[]>, known: Set<string>, closing: ClosingCall[]): void {
  const { services, endpoints, functions, events } = ctx.specData;
  const service = services[serviceId]!.name;
  const split = (key: string): [string, string] => [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  const findEntry = (key: string) => {
    const [kind, id] = split(key);
    return kind === 'event' ? undefined : (kind === 'function' ? functions : endpoints)?.[id];
  };
  const describe = (key: string): string => {
    const entry = findEntry(key);
    return entry === undefined ? `event "${events?.[split(key)[1]]?.name}"` : `"${entry.name}" of ${services[entry.serviceId]?.name}`;
  };
  const missing = [...new Set([...own].flatMap((key) => targets.get(key) ?? []))].filter((key) => !known.has(key) && findEntry(key) !== undefined);
  const inside = missing.filter((key) => app.serviceIds.includes(findEntry(key)!.serviceId));
  const unwritten = [...inside, ...unsent.map((id) => `event:${id}`)];
  if (unwritten.length > 0) {
    ctx.log('warn', `${service}: no line stands for ${unwritten.map(describe).sort().join(', ')}: the workload ${app.name} runs its services in one app, and genara/spring-boot writes one app per service; take ${service} out of the workload to get them`);
  }
  const lost = missing.filter((key) => key.startsWith('function:') && !inside.includes(key));
  if (lost.length > 0) ctx.log('warn', `${service}: calls ${lost.map(describe).sort().join(', ')}, which runs in another app: a function has no route, so no line stands for the call; connect an endpoint instead`);
  const circles = closing.filter(([caller, callee]) => own.has(caller.startsWith('event:') ? callee : caller)).map(([caller, callee]) => `${describe(caller)} -> ${describe(callee)}`);
  if (circles.length > 0) ctx.log('warn', `${service}: no line stands for ${circles.sort().join(', ')}: the call closes a circle that would never end; write it where a condition ends it`);
}
