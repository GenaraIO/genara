import { buildAppUnits, definePlugin } from '@genara-io/plugin-sdk';
import { writeEnvConfig } from './env-config.js';
import { applyGroup } from './group/apply-group.js';
import { writeHealth } from './health.js';
import { applyStandalone } from './standalone.js';

export default definePlugin({
  async apply(ctx) {
    // The apps of the spec's workloads in the scope of this installation; a service in none is an app of its own.
    const services = ctx.specData.services ?? {};
    for (const unit of buildAppUnits(ctx)) {
      if (!unit.grouped) await applyStandalone(ctx, unit.serviceIds[0]!, unit.dir);
      else await applyGroup(ctx, unit.dir, unit.serviceIds.map((id) => services[id]!).sort((left, right) => left.name.localeCompare(right.name)));
    }
    await writeHealth(ctx);
    await writeEnvConfig(ctx);
  },
});
