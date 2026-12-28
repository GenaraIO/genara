import { buildAppUnits, definePlugin, type PluginContext } from '@genara-io/plugin-sdk';
import { accountsConf } from './accounts.js';
import type { App, Framework } from './app.js';
import { addVariables } from './env.js';
import { fastapi } from './fastapi.js';
import { type EventFlow, eventFlows, listAppEvents, listAppStreams, nameApp } from './flows.js';
import { gin } from './gin.js';
import { nestjs } from './nestjs.js';
import { springBoot } from './spring-boot.js';
import { streamResources, type StreamSettings, streamSettings, withStreamNames } from './streams.js';

const HELM_CHART = 'genara/helm';
export const ACCOUNTS_TEMPLATE = 'deployment-config/app/templates/nats-accounts.yaml';
export const STREAMS_TEMPLATE = 'deployment-config/app/templates/nats-streams.yaml';

const FRAMEWORKS: Framework[] = [nestjs, fastapi, springBoot, gin];

// trustDomain and namespace come from the chart values the platform injects, so the SPIFFE IDs match the cluster.
const IDENTITY = { trustDomain: '{{ .Values.trustDomain }}', namespace: '{{ .Values.namespace }}', natsNamespace: 'nats' };

const indent = (text: string, spaces: number) =>
  text
    .split('\n')
    .map((row) => (row ? ' '.repeat(spaces) + row : row))
    .join('\n');

/** The accounts and streams of the cluster, for a project with a chart. */
async function writeCluster(ctx: PluginContext, flows: EventFlow[], settings: StreamSettings): Promise<void> {
  await ctx.workspace.write(STREAMS_TEMPLATE, streamResources(flows, settings));
  const conf = accountsConf(flows, IDENTITY);
  await ctx.workspace.write(
    ACCOUNTS_TEMPLATE,
    ['apiVersion: v1', 'kind: ConfigMap', 'metadata:', '  name: nats-accounts', 'data:', '  accounts.conf: |', indent(conf, 4)].join('\n'),
  );
}

async function findFramework(ctx: PluginContext, app: App): Promise<Framework | undefined> {
  for (const framework of FRAMEWORKS) if (await framework.isApp(ctx, app)) return framework;
  return undefined;
}

export default definePlugin({
  async apply(ctx) {
    const settings = streamSettings(ctx.config.options ?? {});
    const flows = withStreamNames(eventFlows(ctx), settings.names);
    if (flows.length === 0) return;
    if (ctx.plugins.has(HELM_CHART)) await writeCluster(ctx, flows, settings);

    const unknown: string[] = [];
    for (const unit of buildAppUnits(ctx)) {
      // An app takes the events of every service in it: a group publishes and consumes what its services do.
      const events = listAppEvents(ctx, unit.serviceIds, flows);
      // Nothing to send and nothing to read: a client would be a file to take out again.
      if (events.published.length === 0 && events.consumed.length === 0) continue;
      const app: App = { unit, name: nameApp(unit.name), events, streams: listAppStreams(events, flows, settings) };
      const framework = await findFramework(ctx, app);
      if (!framework) {
        unknown.push(unit.name);
        continue;
      }
      await framework.write(ctx, app);
      await addVariables(ctx, app);
    }
    if (unknown.length > 0) ctx.log('warn', `${unknown.join(', ')}: not an app of a framework genara/nats knows, so its events are neither sent nor read`);
  },
});
