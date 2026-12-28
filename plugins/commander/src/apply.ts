import { definePlugin, listElements } from '@genara-io/plugin-sdk';
import { buildApps, parseContext, parseVariants, parseWords, type AppModel } from './model.js';
import {
  firstWords,
  hasWordBins,
  renderBin,
  renderCommand,
  renderHandler,
  renderMain,
  renderPackageJson,
  renderProgram,
  renderSetup,
  renderTest,
  renderTransport,
  renderTsconfig,
  renderTypes,
} from './render.js';

const describeKinds = (app: AppModel): string => {
  const own = app.commands.filter((command) => !command.call).length;
  return own === 0 ? 'REST client' : own === app.commands.length ? 'own commands' : `${own} of your own, the others a REST client`;
};

export default definePlugin({
  async apply(ctx) {
    const scope = listElements(ctx, 'genara/commander', 'service');
    const prefix = String(ctx.config.options.binPrefix ?? '');
    const dispatcher = String(ctx.config.options.dispatcher ?? '');
    const variants = parseVariants((ctx.config.options.variants ?? []) as string[]);
    // The workloads of the spec: each one in scope is one app with the commands of its services.
    const groups = Object.values(ctx.specData.workloads ?? {}).map((workload) => ({ name: workload.name, serviceIds: workload.serviceIds }));
    const renamed = parseWords((ctx.config.options.commands ?? []) as string[]);
    const context = parseContext((ctx.config.options.context ?? []) as string[]);
    for (const app of buildApps(ctx.specData, scope, variants, groups, renamed, context)) {
      const at = (path: string): string => `${app.dir}/${path}`;
      await ctx.workspace.mergeJson(at('package.json'), renderPackageJson(app, prefix, dispatcher) as never);
      await ctx.workspace.write(at('tsconfig.json'), renderTsconfig());
      await ctx.workspace.write(at('src/main.ts'), renderMain());
      await ctx.workspace.write(at('src/program.ts'), renderProgram(app, prefix));
      await ctx.workspace.write(at('src/types.ts'), renderTypes(app));
      await ctx.workspace.write(at('src/setup.ts'), renderSetup(app));
      if (hasWordBins(app, prefix, dispatcher)) for (const word of firstWords(app)) await ctx.workspace.write(at(`src/bin/${word}.ts`), renderBin(word));
      if (app.mode === 'client') await ctx.workspace.write(at('src/transport.ts'), renderTransport(app));
      for (const command of app.commands) {
        await ctx.workspace.write(at(`src/commands/${command.file}.ts`), renderCommand(command));
        if (!command.call) await ctx.workspace.write(at(`src/handlers/${command.file}.ts`), renderHandler(command));
      }
      await ctx.workspace.write(at('tests/commands.test.ts'), renderTest(app));
      ctx.log('info', `${app.dir}: ${app.commands.length} commands (${describeKinds(app)})`);
    }
  },
});
