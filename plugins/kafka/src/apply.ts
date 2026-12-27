import { buildAppUnits, definePlugin, inScope, type PluginContext, referenceOf } from '@genara-io/plugin-sdk';
import type { App, Framework } from './app.js';
import { addVariables } from './env.js';
import { fastapi } from './fastapi.js';
import { listAppEvents } from './flows.js';
import { gin } from './gin.js';
import { nestjs } from './nestjs.js';
import { springBoot } from './spring-boot.js';

const FRAMEWORKS: Framework[] = [
  nestjs,
  fastapi,
  springBoot,
  gin,
];

async function findFramework(ctx: PluginContext, app: App): Promise<Framework | undefined> {
  for (const framework of FRAMEWORKS) if (await framework.isApp(ctx, app)) return framework;
  return undefined;
}

export default definePlugin({
  async apply(ctx) {
    const scope = referenceOf(ctx, 'genara/kafka')?.serviceIds;
    const unknown: string[] = [];
    for (const unit of buildAppUnits(ctx)) {
      if (!inScope(unit, scope)) continue;
      // An app takes the events of every service in it: a group publishes and consumes what its services do.
      const app: App = { unit, events: listAppEvents(ctx.specData, unit.serviceIds) };
      // Nothing to send and nothing to read: a client would be a file to take out again.
      if (app.events.published.length === 0 && app.events.consumed.length === 0) continue;
      const framework = await findFramework(ctx, app);
      if (!framework) {
        unknown.push(unit.name);
        continue;
      }
      await framework.write(ctx, app);
      await addVariables(ctx, app);
    }
    if (unknown.length > 0) ctx.log('warn', `${unknown.join(', ')}: not an app of a framework genara/kafka knows, so its events are neither sent nor read`);
  },
});
