import { definePlugin } from '@genara-io/plugin-sdk';
import { inScope, inUnit, referenceOf, unitsOf } from './units';

// The declaration is static manifest data genara/nestjs renders; this only adds the runtime dependency to every app in scope.
export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/valibot');
    for (const unit of unitsOf(ctx)) {
      if (!inScope(unit, own?.serviceIds)) continue;
      await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { valibot: '^1.4.2' } });
    }
  },
});
