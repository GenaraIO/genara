import type { PluginContext } from '@genara-io/plugin-sdk';
import { formatPythonDocstring, formatPythonString, PYTHON, wrapPythonCall } from '@genara-io/plugin-sdk/declaration';
import { createPythonWriter } from '@genara-io/plugin-sdk/writer';
import { sortByCreation } from './call-plan.js';
import { type Calls, type Dependency, findCallees, listNeeds, resolvePayload, writeCalls } from './calls.js';
import { buildFunctionsArguments, FUNCTIONS_CLASS, FUNCTIONS_MODULE } from './functions.js';
import { writeDataType } from './routes.js';
import { CLIENTS_PACKAGE, needsTokens } from './service-clients.js';
import { describeWhole } from './values.js';

const TOKENS = `${CLIENTS_PACKAGE}.service_tokens`;

/** The events the model leads to a handler or a function of this app, the oldest first. */
const listReceived = (spec: PluginContext['specData'], calls: Calls): { id: string; name: string }[] =>
  sortByCreation(spec.events)
    .filter(([id]) => calls.dependencies.some(({ broker }) => broker?.events.has(id)) && findCallees(calls, `event:${id}`).some(({ kind }) => kind !== 'method'))
    .map(([id, { name }]) => ({ id, name }));

/**
 * `app/consumers.py`: a function per event the app receives, with a line per method it goes to. Undefined if it receives none.
 * No request stands behind an event, so the app builds here what FastAPI builds for a request.
 */
export function renderConsumers(spec: PluginContext['specData'], calls: Calls, isCallerKnown: boolean): string | undefined {
  const received = listReceived(spec, calls);
  if (received.length === 0) return undefined;
  // An event can lead to an endpoint of another app too, which receives it itself.
  const own: Calls = { ...calls, targets: new Map([...calls.targets, ...received.map(({ id }): [string, string[]] => [`event:${id}`, calls.targets.get(`event:${id}`)!.filter((target) => calls.callees.get(target)?.kind !== 'method')])]) };
  const needed = new Set(received.flatMap(({ id }) => listNeeds(own, `event:${id}`)));
  const fields = new Map<Dependency, string>(calls.dependencies.map((dependency) => [dependency, dependency.name]));
  const functionArguments = needed.has(calls.functionsDependency) ? buildFunctionsArguments(calls, fields) : [];
  for (const { dependency } of functionArguments) needed.add(dependency);
  const clients = calls.dependencies.filter((dependency) => dependency.client && needed.has(dependency));
  const senders = calls.dependencies.filter((dependency) => dependency.broker && needed.has(dependency));

  const taken = new Set(['consume_events', ...calls.dependencies.map(({ name }) => name)]);
  const [http, issuer, tokens] = ['http', 'issuer', 'tokens'].map((name) => PYTHON.uniqueName(name, taken)) as [string, string, string];
  const consumers = calls.dependencies.flatMap(({ name, broker }) => (broker && received.some(({ id }) => broker.events.has(id)) ? [{ ...broker, name: PYTHON.uniqueName(`${name}_consumer`, taken) }] : []));
  // Named over all events of the project: a connection renames none.
  const handlers = new Map(sortByCreation(spec.events).map(([id, { name }]) => [id, PYTHON.uniqueName(PYTHON.functionName(`handle ${name}`), taken)]));
  const file = createPythonWriter().declare(...taken, 'payload');

  const parameters = consumers.map(({ name, module }) => `${name}: ${file.use(module, 'Consumer')}`);
  for (const sender of senders) parameters.push(`${sender.name}: ${sender.write(file)}`);
  if (clients.length > 0) parameters.push(`${http}: ${file.use(`${CLIENTS_PACKAGE}.service_client`, 'HttpClient')}`);
  const hasTokens = needsTokens(clients.map(({ client }) => client!));
  const useLifespan = (type: string, dependency = ''): string => `${file.use('typing', 'Annotated')}[${type}, ${file.use('fastapi', 'Depends')}(${dependency === '' ? '' : `${dependency}, `}scope="lifespan")]`;
  if (hasTokens && isCallerKnown) parameters.push(`${issuer}: ${useLifespan(file.use(TOKENS, 'TokenIssuer'), file.use(TOKENS, 'open_token_issuer'))}`);
  else if (hasTokens) parameters.push(`${tokens}: ${useLifespan(file.use(TOKENS, 'ServiceTokens'))}`);

  file.line().wrap('async def consume_events(', parameters, `) -> ${file.use('collections.abc', 'AsyncIterator')}[None]:`);
  file.indent(() => {
    file.line('"""Hands each event to the methods the model connects it with, as long as the app runs."""');
    if (hasTokens && isCallerKnown) file.line(`${tokens} = ${file.use(TOKENS, 'ServiceTokens')}(${issuer}, None)`);
    for (const { name, client } of clients) file.line(`${name} = ${file.use(`${CLIENTS_PACKAGE}.${client!.module}`, client!.className)}(${http}${client!.audience === undefined ? '' : `, ${tokens}`})`);
    if (needed.has(calls.functionsDependency)) file.wrap(`${calls.functionsDependency.name} = ${file.use(FUNCTIONS_MODULE, FUNCTIONS_CLASS)}(`, functionArguments.map(({ argument }) => argument), ')');

    const subscriptions = received.map(({ id, name }) => {
      const payload = resolvePayload(spec, id);
      const type = (payload && writeDataType(payload, file)) ?? file.use('typing', 'Any');
      file.line().line(`async def ${handlers.get(id)}(payload: ${type}) -> None:`);
      file.indent(() => {
        file.line(formatPythonDocstring(`Receives ${name}.`, ''));
        writeCalls(file, own, `event:${id}`, payload ? [{ ...describeWhole(calls.typing, 'payload', payload), expression: 'payload' }] : [], {
          depth: 2,
          fields,
          bound: new Set(),
          nameRoute: ({ functionName }) => file.use('app.routes', functionName),
        });
      });
      return { id, items: [formatPythonString(name), type, handlers.get(id)!] };
    });

    file.line();
    const open = ([consumer, ...rest]: typeof consumers, depth: number): void => {
      if (consumer === undefined) return void file.line('yield');
      const handler = file.use(consumer.module, 'EventHandler');
      const own = subscriptions.filter(({ id }) => consumer.events.has(id)).map(({ items }) => {
        const text = `${handler}(${items.join(', ')})`;
        // Broken as ruff breaks it: an argument too long for a line of its own breaks once more.
        return text.length <= 119 - 4 * depth ? text : wrapPythonCall(' '.repeat(4 * depth), `${handler}(`, items, ')').trimStart();
      });
      file.wrap(`async with ${consumer.name}.run(`, own, '):');
      file.indent(() => open(rest, depth + 1));
    };
    open(consumers, 2);
  });
  return file.toString();
}
