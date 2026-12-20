import { definePlugin } from '@genara-io/plugin-sdk';
import { accountsConf } from './accounts.js';
import { eventFlows } from './flows.js';
import { streamResources, streamSettings, withStreamNames } from './streams.js';

const HELM_CHART = 'genara/helm';
export const ACCOUNTS_TEMPLATE = 'deployment-config/app/templates/nats-accounts.yaml';
export const STREAMS_TEMPLATE = 'deployment-config/app/templates/nats-streams.yaml';

// trustDomain and namespace come from the chart values the platform injects, so the SPIFFE IDs match the cluster.
const IDENTITY = { trustDomain: '{{ .Values.trustDomain }}', namespace: '{{ .Values.namespace }}', natsNamespace: 'nats' };

const indent = (text: string, spaces: number) =>
  text
    .split('\n')
    .map((row) => (row ? ' '.repeat(spaces) + row : row))
    .join('\n');

export default definePlugin({
  async apply(ctx) {
    if (!ctx.plugins.has(HELM_CHART)) return;
    const settings = streamSettings(ctx.config.options ?? {});
    const flows = withStreamNames(eventFlows(ctx.specData), settings.names);
    if (flows.length === 0) return;
    await ctx.workspace.write(STREAMS_TEMPLATE, streamResources(flows, settings));
    const conf = accountsConf(flows, IDENTITY);
    await ctx.workspace.write(
      ACCOUNTS_TEMPLATE,
      ['apiVersion: v1', 'kind: ConfigMap', 'metadata:', '  name: nats-accounts', 'data:', '  accounts.conf: |', indent(conf, 4)].join('\n'),
    );
  },
});
