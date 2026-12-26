import { buildAppUnits, definePlugin, optionsFor, referenceOf } from '@genara-io/plugin-sdk';
import { writeEnvConfig } from './env-config.js';
import { applyGroup } from './group/apply-group.js';
import { writeHealth } from './health.js';
import { applyStandalone } from './standalone.js';

export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/nestjs');
    // The apps of the spec's workloads in the scope of this installation; a service in none is an app of its own.
    const services = ctx.specData.services ?? {};
    const units = buildAppUnits(ctx);
    for (const unit of units) {
      if (!unit.grouped) await applyStandalone(ctx, unit.serviceIds[0]!, unit.dir, optionsFor(ctx, own, unit).resources === true);
      else await applyGroup(ctx, unit.dir, unit.serviceIds.map((id) => services[id]!).sort((left, right) => left.name.localeCompare(right.name)));
    }
    await writeHealth(ctx);
    await writeEnvConfig(ctx);
    // One line for all of them; a group has a main.ts of its own kind.
    const count = units.filter((unit) => !unit.grouped).length;
    if (count > 0) ctx.log('info', `${count} service(s)${count > 1 ? ', each a program of its own' : ''}, listening on PORT or 3020; an invalid or unknown field answers 400`);
  },
});
