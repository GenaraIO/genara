import type { PluginContext } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { createTypeScriptWriter, type TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import { sortByCreation } from './event-methods.js';
import { type AppCalls, buildKey, describePayload, type EventClient, findCallees, formatCall } from './resources/calls.js';
import type { PlacedResource } from './resources/plan-app.js';
import { buildDtoModule, useType } from './resources/render.js';
import { resolvePayload } from './resources/values.js';
import { buildDtoNames } from './template/controller.js';
import { declarationFor } from './template/declaration.js';
import type { PluginInput } from './template/plugin-input.js';

type Spec = PluginContext['specData'];

const NEST = '@nestjs/common';

/** The class that hands the events an app receives to its services, with its file below src: KafkaHandlers in kafka/kafka-handlers. */
export function nameEventHandlers({ module, className }: EventClient): [string, string] {
  const [folder, broker] = [module.slice(0, -'.service'.length), className.slice(0, -'Service'.length)];
  return [`${broker}Handlers`, `${folder}/${folder}-handlers`];
}

const READ_CLASS = `/** The names of the fields that do not fit, without their values: an event can hold personal data. */
const listFields = (errors: ValidationError[], parent = ''): string[] =>
  errors.flatMap(({ property, children }) => (children?.length ? listFields(children, \`\${parent}\${property}.\`) : [\`\${parent}\${property}\`]));

/** The event as its class reads it. */
async function readClass<T extends object>(type: ClassConstructor<T>, payload: unknown): Promise<T> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) throw new UnreadableEvent([]);
  const event = plainToInstance(type, payload);
  // A type without rules has nothing to check, as in the ValidationPipe.
  const errors = await validate(event, { forbidUnknownValues: false });
  if (errors.length > 0) throw new UnreadableEvent(listFields(errors));
  return event;
}`;

const READ_SCHEMA = `type Schema<T> = {
  '~standard': {
    validate: (value: unknown) => Result<T> | Promise<Result<T>>;
  };
};
type Result<T> = { value: T; issues?: undefined } | { issues: readonly { path?: readonly (PropertyKey | { key: PropertyKey })[] }[] };

/** The event as its schema reads it. An error names the fields, not their values: an event can hold personal data. */
async function readSchema<T>(schema: Schema<T>, payload: unknown): Promise<T> {
  const result = await schema['~standard'].validate(payload);
  if (result.issues) {
    throw new UnreadableEvent(result.issues.map(({ path = [] }) => path.map((step) => String(typeof step === 'object' ? step.key : step)).join('.')));
  }
  return result.value;
}`;

// Stands in a line for the payload until it is known whether a line needs it.
const PLACE = '\0';

/** The payload as its data type: a message is JSON, where dates are text and nothing is a class. */
function buildPayload(file: TypeScriptWriter, spec: Spec, eventId: string, plugins: PluginInput): string {
  const type = resolvePayload(spec, eventId);
  if (!type) return 'payload';
  if (type.isPredefined) return type.name.toUpperCase() === 'DATE' ? 'new Date(payload)' : 'payload';
  const { validation } = declarationFor(type.id, plugins);
  if (validation === 'class-validator') return `await readClass(${useType(file, type, plugins, false, '..')}, payload)`;
  return validation === 'schema' ? `await readSchema(${file.use(buildDtoModule(type, '..'), buildDtoNames(type, plugins)[1]!)}, payload)` : 'payload';
}

/** `src/kafka/kafka-handlers.ts`: one handler per event the app receives over a broker, with a line per method it goes to. Undefined if it receives none. */
export function eventHandlersTs(spec: Spec, resources: PlacedResource[], calls: AppCalls, events: EventClient, plugins: PluginInput): string | undefined {
  const own = new Set<object>(resources);
  const carried = new Set(events.events);
  const received = sortByCreation(spec.events).flatMap(([id, { name }]) => {
    if (!carried.has(id)) return [];
    const receivers = findCallees(calls, buildKey('event', id)).filter(({ owner }) => own.has(owner));
    return receivers.length > 0 ? [{ id, name, receivers }] : [];
  });
  if (received.length === 0) return undefined;

  const [className] = nameEventHandlers(events);
  const file = createTypeScriptWriter().declare(className, 'Result', 'Schema', 'listFields', 'readClass', 'readSchema');
  const taken = new Set([events.field, 'onModuleInit']);
  // Named over all of the app: another event renames no property.
  const fields = new Map<object, string>(resources.map((resource) => [resource, TYPESCRIPT.uniqueName(resource.field, taken)]));
  const handlers = received.map(({ id, name, receivers }) => {
    const payload = describePayload(spec, id, PLACE);
    const calls = receivers.map(({ owner, method, buildArguments }) => formatCall(fields.get(owner), method, buildArguments(payload ? [payload] : [])));
    // Read only where a method takes it: the import of a type nobody uses is an error of the linter.
    const usesPayload = calls.some((line) => line.includes(PLACE));
    const read = usesPayload ? buildPayload(file, spec, id, plugins) : '';
    return { name, lines: calls.map((line) => line.replaceAll(PLACE, () => read)), usesPayload, read };
  });
  const called = new Set<object>(received.flatMap(({ receivers }) => receivers.map(({ owner }) => owner)));
  const injections = [
    `private readonly ${events.field}: ${file.use(`../${events.module}`, events.className)}`,
    ...resources.filter((resource) => called.has(resource)).map((resource) => `private readonly ${fields.get(resource)}: ${file.use(`../${resource.dir}/${resource.folder}.service`, resource.service)}`),
  ];
  const uses = (helper: string): boolean => handlers.some(({ read }) => read.startsWith(`await ${helper}(`));
  const helpers = [uses('readClass') ? READ_CLASS : '', uses('readSchema') ? READ_SCHEMA : ''].filter((helper) => helper !== '');
  if (helpers.length > 0) file.use(`../${events.module}`, 'UnreadableEvent');
  if (uses('readClass')) {
    file.use('class-transformer', 'ClassConstructor', { form: 'type' });
    file.use('class-transformer', 'plainToInstance');
    file.use('class-validator', 'validate');
    file.use('class-validator', 'ValidationError', { form: 'type' });
  }

  for (const helper of helpers) {
    for (const line of helper.split('\n')) file.line(line);
    file.line();
  }
  file.line('/** Hands each event to the methods the model connects it with. */');
  file.line(`@${file.use(NEST, 'Injectable')}()`);
  file.line(`export class ${className} implements ${file.use(NEST, 'OnModuleInit')} {`);
  file.indent(() => {
    file.wrap('constructor(', injections, ') {}');
    file.line();
    file.line('onModuleInit(): void {');
    file.indent(() => {
      for (const { name, lines, usesPayload } of handlers) {
        file.line(`this.${events.field}.on(${TYPESCRIPT.stringLiteral(name)}, async (${usesPayload ? 'payload' : ''}) => {`);
        file.indent(() => lines.forEach((line) => file.line(line)));
        file.line('});');
      }
    });
    file.line('}');
  });
  file.line('}');
  return file.toString();
}
