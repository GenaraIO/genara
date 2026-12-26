import { definePlugin } from '@genara-io/plugin-sdk';
import { renderTest, renderUsage, USAGE_SPEC_VERSION, weaveUsage } from './render.js';

// The program of an app: services/<app>/src/program.ts.
const PROGRAM = /^services\/[^/]+\/src\/program\.ts$/;

export default definePlugin({
  async apply(ctx) {
    for (const path of (await ctx.workspace.list('services')).filter((each) => PROGRAM.test(each)).sort()) {
      const program = await ctx.workspace.read(path);
      const woven = program === null ? null : weaveUsage(program);
      // A program.ts of something else than genara/commander.
      if (woven === null) continue;
      const app = path.slice(0, -'/src/program.ts'.length);
      await ctx.workspace.write(path, woven);
      await ctx.workspace.write(`${app}/src/usage.ts`, renderUsage());
      await ctx.workspace.write(`${app}/tests/usage.test.ts`, renderTest());
      await ctx.workspace.mergeJson(`${app}/package.json`, { dependencies: { '@usage-spec/commander': USAGE_SPEC_VERSION } });
      ctx.log('info', `${app}: --usage-spec prints its usage spec`);
    }
  },
});
