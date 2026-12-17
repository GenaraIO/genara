import { definePlugin } from "@genara-io/plugin-sdk";
import { inScope, inUnit, referenceOf, unitsOf } from "./units";
import { ZOD_VERSION } from "./types";

// The declaration is manifest data the app plugin renders with; this only adds the runtime dependency to every app in scope.
export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, "genara/zod");
    for (const unit of unitsOf(ctx)) {
      if (!inScope(unit, own?.serviceIds)) continue;
      await ctx.workspace.mergeJson(inUnit(unit, "package.json"), { dependencies: { zod: ZOD_VERSION } });
    }
  },
});
