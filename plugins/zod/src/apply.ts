import { buildAppUnits, definePlugin, inScope, inUnit, referenceOf } from "@genara-io/plugin-sdk";
import { ZOD_VERSION } from "./types";

// The declaration is manifest data the app plugin renders with; this only adds the runtime dependency to every app in scope.
export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, "genara/zod");
    // Without a scope of its own it follows genara/nestjs: a service of another framework has no app to join.
    const scope = own?.serviceIds?.length ? own.serviceIds : referenceOf(ctx, "genara/nestjs")?.serviceIds;
    for (const unit of buildAppUnits(ctx)) {
      if (!inScope(unit, scope)) continue;
      await ctx.workspace.mergeJson(inUnit(unit, "package.json"), { dependencies: { zod: ZOD_VERSION } });
    }
  },
});
