import { appliesToUnit, buildAppUnits, definePlugin, inUnit, optionsFor } from '@genara-io/plugin-sdk';

const IGNORE = `dist/
coverage/
node_modules/
`;

export default definePlugin({
  async apply(ctx) {
    for (const unit of buildAppUnits(ctx)) {
      if (!appliesToUnit(ctx, 'genara/prettier', unit)) continue;
      const { semi, singleQuote, tabWidth, trailingComma } = optionsFor(ctx, unit);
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
