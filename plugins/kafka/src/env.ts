import { inUnit, type PluginContext } from '@genara-io/plugin-sdk';
import type { App } from './app.js';

const ENV_MARKER = '# Kafka (genara/kafka)';

const buildEnvBlock = (appName: string): string => `
${ENV_MARKER}
KAFKA_BROKERS=localhost:9092
KAFKA_CLIENT_ID=${appName}
KAFKA_GROUP_ID=${appName}
KAFKA_SSL=false
`;

/** Adds the variables of the client to .env-example, once; every framework reads the same ones. */
export async function addVariables(ctx: PluginContext, { unit }: App): Promise<void> {
  const path = inUnit(unit, '.env-example');
  const env = await ctx.workspace.read(path);
  if (env === null || env.includes(ENV_MARKER)) return;
  await ctx.workspace.write(path, `${env.endsWith('\n') ? env : `${env}\n`}${buildEnvBlock(unit.name)}`);
}
