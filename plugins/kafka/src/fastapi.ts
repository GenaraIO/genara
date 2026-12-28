import { inUnit } from '@genara-io/plugin-sdk';
import { mergePythonRequirements, PYTHON } from '@genara-io/plugin-sdk/declaration';
import type { Framework } from './app.js';
import { nameEventMethods, sortByCreation } from './event-methods.js';
import { kafkaPy } from './fastapi-files.js';

/** A client written for asyncio, without threads or a C library behind it. */
const KAFKA_REQUIREMENT = 'aiokafka>=0.15,<1';

export const fastapi: Framework = {
  isApp: (ctx, { unit }) => ctx.workspace.exists(inUnit(unit, 'app/main.py')),

  async write(ctx, { unit, events }) {
    // The names genara/fastapi gives the methods in its calls: over all events of the project, in Python's spelling.
    const taken = new Set<string>();
    const names = nameEventMethods(ctx.specData);
    const methods = new Map(sortByCreation(ctx.specData.events).map(([id, { name }]) => [names.get(id)!, PYTHON.uniqueName(PYTHON.functionName(`send ${name}`), taken)]));

    const published = events.published.map((event) => ({ ...event, send: methods.get(event.send)! }));
    // genara/fastapi writes this file where an event reaches a method; it starts the consumer and holds the handlers.
    const isConsumer = (await ctx.workspace.read(inUnit(unit, 'app/consumers.py')))?.includes('from app.kafka import') === true;
    const hasClients = await ctx.workspace.exists(inUnit(unit, 'app/service_clients/service_client.py'));
    await ctx.workspace.write(inUnit(unit, 'app/kafka.py'), kafkaPy(published, isConsumer, hasClients));

    const requirements = inUnit(unit, 'requirements.txt');
    await ctx.workspace.write(requirements, mergePythonRequirements(await ctx.workspace.read(requirements), [KAFKA_REQUIREMENT]));
  },
};
