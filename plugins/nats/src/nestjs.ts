import { applyModuleRegistration, inUnit } from '@genara-io/plugin-sdk';
import type { Framework } from './app.js';
import { natsService, useFieldNames } from './nestjs-files.js';
import { NATS_JS_VERSION } from './versions.js';

export const nestjs: Framework = {
  isApp: (ctx, { unit }) => ctx.workspace.exists(inUnit(unit, 'src/app.module.ts')),

  async write(ctx, app) {
    const { unit } = app;
    // genara/nestjs writes this file into an app whose code calls a field differently than the model.
    const isRenaming = await ctx.workspace.exists(inUnit(unit, 'src/utils/field-names.ts'));
    await ctx.workspace.write(inUnit(unit, 'src/nats.service.ts'), isRenaming ? useFieldNames(natsService(app)) : natsService(app));

    const modulePath = inUnit(unit, 'src/app.module.ts');
    const source = (await ctx.workspace.read(modulePath))!;
    const result = applyModuleRegistration({ path: modulePath, source }, 'providers', [{ symbol: 'NatsService', from: './nats.service' }]);
    for (const skipped of result.skipped) ctx.log('info', `${modulePath}: ${skipped}`);
    if (result.source !== source) await ctx.workspace.write(modulePath, result.source);

    // genara/nestjs rewrites package.json every run; the merge has to follow every run.
    await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { '@nats-io/jetstream': NATS_JS_VERSION, '@nats-io/transport-node': NATS_JS_VERSION } });
  },
};
