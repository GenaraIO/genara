import { definePlugin } from '@genara-io/plugin-sdk';
import { inScope, inUnit, optionsFor, referenceOf, unitsOf } from './units';

// Pinned exactly: the CLI formats synced files with this binary, so a newer one must not reformat them on its own.
const BIOME_VERSION = '2.6.11';

export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/biome');
    for (const unit of unitsOf(ctx)) {
      if (!inScope(unit, own?.serviceIds)) continue;
      const { semicolons, singleQuote, indentWidth, trailingCommas } = optionsFor(ctx, own, unit);
      const config = {
        $schema: `https://biomejs.dev/schemas/${BIOME_VERSION}/schema.json`,
        formatter: { enabled: true, indentStyle: 'space', indentWidth },
        javascript: {
          // NestJS reads its parameters through decorators such as @Body(); Biome refuses them unless this is on.
          parser: { unsafeParameterDecoratorsEnabled: true },
          formatter: { quoteStyle: singleQuote ? 'single' : 'double', semicolons: semicolons ? 'always' : 'asNeeded', trailingCommas },
        },
        // Formatting only: linting stays with ESLint, and import sorting would fail `biome check` on files the CLI only formats.
        linter: { enabled: false },
        assist: { enabled: false },
      };
      await ctx.workspace.write(inUnit(unit, 'biome.json'), `${JSON.stringify(config, null, 2)}\n`);

      await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), {
        devDependencies: { '@biomejs/biome': BIOME_VERSION },
        scripts: { format: 'biome format --write src' },
      });
    }
  },
});
