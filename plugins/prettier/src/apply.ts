import { definePlugin } from '@genara-io/plugin-sdk';
import { inScope, inUnit, optionsFor, referenceOf, unitsOf } from './units';

const IGNORE = `dist/
coverage/
node_modules/
`;

export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/prettier');
    for (const unit of unitsOf(ctx)) {
      if (!inScope(unit, own?.serviceIds)) continue;
      const { semi, singleQuote, tabWidth, trailingComma } = optionsFor(ctx, own, unit);
      const config = { semi, singleQuote, tabWidth, trailingComma };
      await ctx.workspace.write(inUnit(unit, '.prettierrc'), `${JSON.stringify(config, null, 2)}\n`);

      await ctx.workspace.write(inUnit(unit, '.prettierignore'), IGNORE);

      await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), {
        devDependencies: { prettier: '^3.4.2' },
        scripts: { format: 'prettier --write "src/**/*.ts"' },
      });
    }
  },
});
