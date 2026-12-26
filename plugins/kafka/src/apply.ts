import { applyModuleRegistration, buildAppUnits, definePlugin, inScope, inUnit, referenceOf } from '@genara-io/plugin-sdk';
import { envBlock, ENV_MARKER, kafkaService } from './files.js';
import { topicsOf } from './flows.js';
import { CONFLUENT_KAFKA_VERSION } from './versions.js';

export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/kafka');
    // Without a scope of its own it follows genara/nestjs: a service of another framework has no app to join.
    const scope = own?.serviceIds?.length ? own.serviceIds : referenceOf(ctx, 'genara/nestjs')?.serviceIds;
    for (const unit of buildAppUnits(ctx)) {
      if (!inScope(unit, scope)) continue;

      // An app takes the topics of every service in it: a group publishes and consumes what its services do.
      const topics = unit.serviceIds.map((id) => topicsOf(ctx.specData, id));
      const merged = {
        published: [...new Set(topics.flatMap((entry) => entry.published))].sort(),
        consumed: [...new Set(topics.flatMap((entry) => entry.consumed))].sort(),
      };
      // Nothing to send and nothing to read: a client would be a file to take out again.
      if (merged.published.length === 0 && merged.consumed.length === 0) continue;
      await ctx.workspace.write(inUnit(unit, 'src/kafka.service.ts'), kafkaService(merged));

      const modulePath = inUnit(unit, 'src/app.module.ts');
      const source = await ctx.workspace.read(modulePath);
      if (source === null) throw new Error(`genara/nestjs left no ${modulePath} to register into`);
      const result = applyModuleRegistration({ path: modulePath, source }, 'providers', [
        { symbol: 'KafkaService', from: './kafka.service' },
      ]);
      for (const skipped of result.skipped) ctx.log('info', `${modulePath}: ${skipped}`);
      if (result.source !== source) await ctx.workspace.write(modulePath, result.source);

      // genara/nestjs rewrites package.json every run; the merge has to follow every run.
      await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { '@confluentinc/kafka-javascript': CONFLUENT_KAFKA_VERSION } });

      const envPath = inUnit(unit, '.env-example');
      const env = await ctx.workspace.read(envPath);
      if (env !== null && !env.includes(ENV_MARKER)) {
        await ctx.workspace.write(envPath, `${env.endsWith('\n') ? env : `${env}\n`}${envBlock(unit.name)}`);
      }
    }
  },
});
