import { inUnit, type PluginContext } from '@genara-io/plugin-sdk';
import type { App } from './app.js';

const ENV_MARKER = '# NATS (genara/nats)';

// The two prefixes stay out of the running example: only accounts such as those of nats-accounts.yaml need them.
const buildEnvBlock = (appName: string): string => `
${ENV_MARKER}
NATS_URL=nats://localhost:4222
# With the accounts of nats-accounts.yaml:
# NATS_JS_API_PREFIX=JS.S.API
# NATS_INBOX_PREFIX=_INBOX_${appName}
`;

/** Adds the variables of the client to .env-example, once; every framework reads the same ones. */
export async function addVariables(ctx: PluginContext, { unit, name }: App): Promise<void> {
  const path = inUnit(unit, '.env-example');
  const env = await ctx.workspace.read(path);
  if (env === null || env.includes(ENV_MARKER)) return;
  await ctx.workspace.write(path, `${env.endsWith('\n') ? env : `${env}\n`}${buildEnvBlock(name)}`);
}
