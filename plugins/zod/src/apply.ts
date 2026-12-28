import { appliesToUnit, buildAppUnits, definePlugin, inUnit } from "@genara-io/plugin-sdk";
import { ZOD_VERSION } from "./types";

// The declaration is manifest data the app plugin renders with; this only adds the runtime dependency to every app in scope.
export default definePlugin({
  async apply(ctx) {
    for (const unit of buildAppUnits(ctx)) {
      if (!appliesToUnit(ctx, "genara/zod", unit)) continue;
      await ctx.workspace.mergeJson(inUnit(unit, "package.json"), { dependencies: { zod: ZOD_VERSION } });
    }
  },
});
