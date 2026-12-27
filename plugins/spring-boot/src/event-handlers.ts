import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { sortByCreation } from './call-plan.js';
import { buildClassCalls, type Caller, findCallees, findPayload, type Owner, type ServiceMethods, useClass } from './class-calls.js';
import { formatStringLiteral } from './java';
import { buildTypeReference, listUsed, type Spec } from './render';
import { describeType, isRecord } from './values.js';

/** The class genara/kafka writes, with a method per event the service sends. */
export const PUBLISHER: Owner = { className: 'KafkaPublisher', folder: 'kafka' };

const HANDLERS: Owner = { className: 'KafkaHandlers', folder: 'kafka' };

/** A method per event, by its id: named over all events of the project, so a connection renames none. genara/kafka names those that send in the same way. */
export function nameEventMethods(spec: Spec, verb: 'send' | 'on'): Map<string, string> {
  const taken = new Set<string>();
  return new Map(sortByCreation(spec.events).map(([id, { name }]) => [id, TYPESCRIPT.uniqueName(TYPESCRIPT.methodName(`${verb} ${name}`), taken)]));
}

/**
 * The group an event is read in. Events of one name share a topic, and a group hands a message to one of its listeners
 * only: from the second event on each has a group of its own.
 */
function buildGroup(spec: Spec, eventId: string): string {
  const { name } = spec.events![eventId]!;
  const place = sortByCreation(spec.events).filter(([, event]) => event.name === name).findIndex(([id]) => id === eventId);
  return place === 0 ? '' : `, groupId = "\${spring.kafka.consumer.group-id}-${place + 1}"`;
}

/** `kafka/KafkaHandlers.java`: a listener per event the service receives, with a line per method it goes to. Undefined if it receives none. */
export function renderEventHandlers(spec: Spec, packageName: string, methods: ServiceMethods): string | undefined {
  const received = sortByCreation(spec.events).flatMap(([id, { name }]) => {
    const callees = findCallees(methods, `event:${id}`).filter(({ owner }) => owner.folder === 'web' || owner.folder === 'service');
    return name && callees.length > 0 ? [{ id, name, payload: findPayload(spec, id), callees }] : [];
  });
  if (received.length === 0) return undefined;

  const callers = received.map(({ id, payload, callees }): Caller => ({
    key: `event:${id}`,
    values: payload === undefined ? [] : [{ ...describeType(spec, payload, 'payload'), expression: 'payload' }],
    locals: [],
    callees,
  }));
  const calls = buildClassCalls(spec, packageName, HANDLERS, methods, callers);
  const names = nameEventMethods(spec, 'on');
  const hasRecords = received.some(({ payload }) => payload !== undefined && isRecord(spec, payload));
  const imports = [...calls.imports];
  const [listener, component] = ['org.springframework.kafka.annotation.KafkaListener', 'org.springframework.stereotype.Component'].map((path) => useClass(spec, path, imports));
  // Without @Payload Spring reads no type off a parameter that has another annotation.
  const marks = ['org.springframework.messaging.handler.annotation.Payload', 'jakarta.validation.Valid'].map((path) => `@${useClass(spec, path, hasRecords ? imports : [])} `).join('');
  const listeners = received.map(({ id, name, payload }) => {
    const parameter = payload === undefined ? '' : `${isRecord(spec, payload) ? marks : ''}${buildTypeReference(spec, payload)} payload`;
    return [
      `  @${listener}(topics = ${formatStringLiteral(name)}${buildGroup(spec, id)})`,
      `  void ${names.get(id)}(${parameter}) {`,
      ...calls.lines.get(`event:${id}`)!.map((line) => `    ${line}`),
      '  }',
    ].join('\n');
  });
  const body = listeners.join('\n\n');
  imports.push(...listUsed(['java.math.BigDecimal', 'java.time.LocalDate'], body));
  return [
    `package ${packageName}.kafka;`,
    '',
    ...(calls.usesModels || hasRecords ? [`import ${packageName}.model.*;`] : []),
    ...[...new Set(imports)].sort().map((name) => `import ${name};`),
    '',
    '/** Hands each event to the methods the model connects it with. */',
    `@${component}`,
    `public class ${HANDLERS.className} {`,
    ...calls.head,
    body,
    '}',
    '',
  ].join('\n');
}
