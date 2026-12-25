import { buildAppUnits, definePlugin, inScope, inUnit, referenceOf } from '@genara-io/plugin-sdk';

// The declaration is static manifest data genara/nestjs renders; this only adds the runtime dependency to every app in scope.
export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/valibot');
    for (const unit of buildAppUnits(ctx)) {
      if (!inScope(unit, own?.serviceIds)) continue;
      await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { valibot: '^1.4.2' } });
    }
  },
});
