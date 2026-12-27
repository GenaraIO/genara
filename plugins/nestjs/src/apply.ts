import { buildAppUnits, definePlugin, inScope, referenceOf } from '@genara-io/plugin-sdk';
import { writeEnvConfig } from './env-config.js';
import { writeHealth } from './health.js';
import { planApps, writeApp } from './write-app.js';

export default definePlugin({
  async apply(ctx) {
    // The apps of the spec's workloads in the scope of this installation; a service in none is an app of its own.
    const scope = referenceOf(ctx, 'genara/nestjs')?.serviceIds;
    const all = buildAppUnits(ctx);
    const units = all.filter((unit) => inScope(unit, scope));
    const apps = planApps(ctx, units, all);
    const served = new Set(units.flatMap((unit) => unit.serviceIds));
    // The apps that lack the same variables share a line.
    const lacking = new Map<string, string[]>();
    for (const app of apps) {
      const { missing, toolRoutes } = await writeApp(ctx, app, served);
      if (missing.length > 0) lacking.set(missing.join(', '), [...(lacking.get(missing.join(', ')) ?? []), app.unit.name]);
      if (toolRoutes.length > 0) ctx.log('warn', `${app.unit.name}: only an external tool calls ${toolRoutes.join(', ')}, and no token names a tool, so the app refuses the call; connect World to open the route`);
    }
    for (const [keys, names] of lacking) ctx.log('warn', `${names.join(', ')}: start only with ${keys}, which the model does not have; add these variables to it, for the identity provider the tokens come from`);
    await writeHealth(ctx, units, new Set(apps.filter((app) => app.access).map((app) => app.unit)));
    await writeEnvConfig(ctx, units);
    // One line for all of them; a workload has a line of its own.
    const count = units.filter((unit) => !unit.grouped).length;
    if (count > 0) ctx.log('info', `${count} service(s)${count > 1 ? ', each a program of its own' : ''}, listening on PORT or 3020; an invalid or unknown field answers 400`);
  },
});
