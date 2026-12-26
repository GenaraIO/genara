import { buildAppUnits, definePlugin, inScope, inUnit, optionsFor, referenceOf } from '@genara-io/plugin-sdk';

const IGNORE = `dist/
coverage/
node_modules/
`;

export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/prettier');
    // Without a scope of its own it follows genara/nestjs: a service of another framework has no app to join.
    const scope = own?.serviceIds?.length ? own.serviceIds : referenceOf(ctx, 'genara/nestjs')?.serviceIds;
    for (const unit of buildAppUnits(ctx)) {
      if (!inScope(unit, scope)) continue;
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
