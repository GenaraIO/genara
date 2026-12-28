import { inUnit } from '@genara-io/plugin-sdk';
import type { Framework } from './app.js';
import { addRequirements, addSums, natsGo } from './gin-files.js';

/** genara/gin starts this client in main.go and writes a method per event around it. */
export const gin: Framework = {
  isApp: (ctx, { unit }) => ctx.workspace.exists(inUnit(unit, 'internal/api/routes.go')),

  async write(ctx, app) {
    const { unit } = app;
    await ctx.workspace.write(inUnit(unit, 'internal/nats/nats.go'), natsGo(app));
    for (const [file, add] of [['go.mod', addRequirements], ['go.sum', addSums]] as const) {
      const text = await ctx.workspace.read(inUnit(unit, file));
      if (text === null) throw new Error(`${unit.dir}/${file} is missing; genara/gin writes it`);
      if (!text.includes('github.com/nats-io/nats.go ')) await ctx.workspace.write(inUnit(unit, file), add(text));
    }
    // genara/gin writes the file only for a service with variables.
    const example = inUnit(unit, '.env-example');
    if (!(await ctx.workspace.exists(example))) await ctx.workspace.write(example, '# The variables of this service.\n');
  },
};
