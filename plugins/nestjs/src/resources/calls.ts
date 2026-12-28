import { HELPERS, type PluginContext, type ServiceBroker } from '@genara-io/plugin-sdk';
import { nameEventMethods } from '../event-methods.js';
import type { ServiceClient } from '../service-clients.js';
import type { PluginInput } from '../template/plugin-input.js';
import { buildFunctionArguments } from './functions.js';
import type { PlacedResource } from './plan-app.js';
import { describeType, listEndpointTargets, pickValue, resolvePayload, type Value } from './values.js';

type Spec = PluginContext['specData'];

/** The key of an end of a connection, such as `function:f1`. */
export const buildKey = (type: 'endpoint' | 'function' | 'event', id: string): string => `${type}:${id}`;

/** The keys of all methods of a resource, those of its endpoints first. */
export const listKeys = ({ endpoints, functions }: Pick<PlacedResource, 'endpoints' | 'functions'>): string[] => [...endpoints.map(({ id }) => buildKey('endpoint', id)), ...functions.map(({ id }) => buildKey('function', id))];

/** The client the plugin of a broker writes into the app, with a method per event the app sends; `events` are all that go over it. */
export type EventClient = { className: string; field: string; module: string; methods: Map<string, string>; events: string[] };

/** A broker named Kafka has `KafkaService` in src/kafka.service.ts: every plugin that carries events names its client this way. */
export function buildEventClient(spec: Spec, { name, published, consumed }: Pick<ServiceBroker, 'name' | 'published' | 'consumed'>): EventClient {
  const module = HELPERS.kebab(name);
  const sent = new Set(published);
  return {
    className: `${HELPERS.pascal(module)}Service`,
    field: HELPERS.camel(module),
    module: `${module}.service`,
    methods: new Map([...nameEventMethods(spec)].filter(([id]) => sent.has(id))),
    events: [...new Set([...published, ...consumed])],
  };
}

/** What an event carries, as a value the code reads with `expression`. */
export function describePayload(spec: Spec, eventId: string, expression: string): Value | undefined {
  const type = resolvePayload(spec, eventId);
  return type && { name: 'payload', type: describeType(type), isOptional: false, isNullable: false, expression };
}

/** A method a connection can lead to, and what a caller with these values hands to it. */
type Callee = { owner: PlacedResource | ServiceClient | EventClient; method: string; buildArguments: (values: Value[]) => string[] };

/** The calls of an app: `targets` of the project's connections, and the methods those in reach of this app stand for. */
export type AppCalls = { targets: Map<string, string[]>; callees: Map<string, Callee> };

export function planCalls(spec: Spec, targets: Map<string, string[]>, resources: PlacedResource[], clients: ServiceClient[], brokers: EventClient[], plugins: PluginInput): AppCalls {
  const callees = new Map<string, Callee>();
  const addEndpoint = (owner: PlacedResource | ServiceClient, endpoint: PlacedResource['endpoints'][number], method: string): void =>
    void callees.set(buildKey('endpoint', endpoint.id), { owner, method, buildArguments: (values) => listEndpointTargets(endpoint).flatMap((target) => pickValue(values, target) ?? []) });
  for (const client of clients) for (const { endpoint, method } of client.endpoints) addEndpoint(client, endpoint, method);
  for (const resource of resources) {
    for (const endpoint of resource.endpoints) addEndpoint(resource, endpoint, resource.handlers.get(endpoint)!);
    for (const entry of resource.functions) callees.set(buildKey('function', entry.id), { owner: resource, method: entry.method, buildArguments: (values) => buildFunctionArguments(spec, entry, plugins, values) });
  }
  for (const broker of brokers) {
    for (const [id, method] of broker.methods) {
      const target = describePayload(spec, id, 'payload');
      callees.set(buildKey('event', id), { owner: broker, method, buildArguments: (values) => [target && pickValue(values, target)].flatMap((value) => value ?? []) });
    }
  }
  return { targets, callees };
}

/** The methods the connections of a method lead to, in the order of its lines. */
export const findCallees = ({ targets, callees }: AppCalls, key: string): Callee[] => (targets.get(key) ?? []).flatMap((target) => callees.get(target) ?? []);

/** One line per connection, whatever its length: another connection then adds a line and changes no other. */
export const formatCall = (field: string | undefined, method: string, given: string[]): string => `await this.${field === undefined ? '' : `${field}.`}${method}(${given.join(', ')});`;
