import { applyModuleRegistration, inUnit } from '@genara-io/plugin-sdk';
import type { Framework } from './app.js';
import { kafkaService, useFieldNames } from './nestjs-files.js';
import { CONFLUENT_KAFKA_VERSION } from './versions.js';

export const nestjs: Framework = {
  isApp: (ctx, { unit }) => ctx.workspace.exists(inUnit(unit, 'src/app.module.ts')),

  async write(ctx, { unit, events }) {
    // genara/nestjs writes this file into an app whose code calls a field differently than the model.
    const isRenaming = await ctx.workspace.exists(inUnit(unit, 'src/utils/field-names.ts'));
    await ctx.workspace.write(inUnit(unit, 'src/kafka.service.ts'), isRenaming ? useFieldNames(kafkaService(events)) : kafkaService(events));

    const modulePath = inUnit(unit, 'src/app.module.ts');
    const source = (await ctx.workspace.read(modulePath))!;
    const result = applyModuleRegistration({ path: modulePath, source }, 'providers', [{ symbol: 'KafkaService', from: './kafka.service' }]);
    for (const skipped of result.skipped) ctx.log('info', `${modulePath}: ${skipped}`);
    if (result.source !== source) await ctx.workspace.write(modulePath, result.source);

    // genara/nestjs rewrites package.json every run; the merge has to follow every run.
    await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { '@confluentinc/kafka-javascript': CONFLUENT_KAFKA_VERSION } });
  },
};
