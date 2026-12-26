import { type AppUnit, buildAppUnits, definePlugin, inScope, referenceOf } from '@genara-io/plugin-sdk';
import { writeEnvConfig } from './env-config.js';
import { writeHealth } from './health.js';
import { writeApp } from './write-app.js';

export default definePlugin({
  async apply(ctx) {
    // The apps of the spec's workloads in the scope of this installation; a service in none is an app of its own.
    const scope = referenceOf(ctx, 'genara/nestjs')?.serviceIds;
    const units = buildAppUnits(ctx).filter((unit) => inScope(unit, scope));
    const checked = new Set<AppUnit>();
    const withoutIssuer: string[] = [];
    for (const unit of units) {
      const { isChecked, isIssuerMissing, toolRoutes } = await writeApp(ctx, unit);
      if (isChecked) checked.add(unit);
      if (isIssuerMissing) withoutIssuer.push(unit.name);
      if (toolRoutes.length > 0) ctx.log('warn', `${unit.name}: only an external tool calls ${toolRoutes.join(', ')}, and no token names a tool, so the app refuses the call; connect World to open the route`);
    }
    if (withoutIssuer.length > 0) ctx.log('warn', `${withoutIssuer.join(', ')}: the routes check a token, and the app starts only with AUTH_ISSUER and AUTH_JWKS_URL; add both variables to the model with the addresses of your identity provider`);
    await writeHealth(ctx, units, checked);
    await writeEnvConfig(ctx, units);
    // One line for all of them; a workload has a line of its own.
    const count = units.filter((unit) => !unit.grouped).length;
    if (count > 0) ctx.log('info', `${count} service(s)${count > 1 ? ', each a program of its own' : ''}, listening on PORT or 3020; an invalid or unknown field answers 400`);
  },
});
