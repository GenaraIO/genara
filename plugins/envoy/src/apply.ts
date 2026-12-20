import { buildGraph, definePlugin, type PluginContext, type Workload } from '@genara-io/plugin-sdk';
import { CHART_ROOT, CHECKLIST_ENTRY, EDGE_TEMPLATE, EDGE_VALUES, EDGE_VALUES_YAML, EDGE_YAML, FRONT_DOOR } from './chart.js';
import { publicPrefixesOf } from './public.js';

export { EDGE_TEMPLATE, EDGE_VALUES, FRONT_DOOR } from './chart.js';
export { prefixOf, publicPrefixesOf } from './public.js';

// One or more URL-safe segments joined by single slashes; rejects spaces, quotes, wildcards and empty segments.
const COOKIE_PREFIX = /^[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/;

// A DNS name: dot-separated labels of lowercase letters, digits and dashes, no dash at either end of a label.
const HOST_NAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** The additional hosts from the option, each checked again here because a stored config can predate the pattern. */
export function hostsOf(raw: unknown): string[] {
  const entries = Array.isArray(raw) ? raw.map((entry) => String(entry).trim()) : [];
  const invalid = entries.filter((entry) => entry.length > 200 || !HOST_NAME.test(entry));
  if (invalid.length > 0) {
    throw new Error(`hosts ${invalid.map((entry) => JSON.stringify(entry)).join(', ')} — only lowercase DNS names such as www.example.com`);
  }
  return [...new Set(entries)];
}

/** Per exposed workload, the cookie-keeping paths from its service config, longest first (Envoy takes the first match). */
export function cookiePrefixesOf(
  roots: Workload[],
  serviceConfig: PluginContext['serviceConfig'],
  catchAll: string | undefined,
  log: PluginContext['log'],
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const root of roots) {
    const raw = serviceConfig[root.serviceId]?.options.cookiePrefixes;
    // Drops trailing slashes, so "sessions/" and "sessions" are one entry.
    const entries = Array.isArray(raw) ? raw.map((entry) => String(entry).replace(/\/+$/, '')) : [];
    if (entries.length === 0) continue;
    if (root.name === catchAll) {
      log('warn', `${root.name}: cookiePrefixes ignored — the catchAll workload keeps every cookie already`);
      continue;
    }
    const invalid = entries.filter((entry) => !COOKIE_PREFIX.test(entry));
    if (invalid.length > 0) {
      throw new Error(`${root.name}: cookiePrefixes ${invalid.map((entry) => JSON.stringify(entry)).join(', ')} — only path segments of letters, digits and . _ ~ -`);
    }
    result.set(root.name, [...new Set(entries)].sort((left, right) => right.length - left.length || left.localeCompare(right)));
  }
  return result;
}

export default definePlugin({
  async apply(ctx) {
    const graph = buildGraph(ctx);
    const roots = graph.workloads.filter((workload) => workload.exposed);
    if (roots.length === 0) {
      ctx.log('info', 'no exposed service in the specification — nothing to put a front door on');
      return;
    }
    // Same Deployment, Service and ServiceAccount name: helm would render both and install neither.
    if (graph.workloads.some((workload) => workload.name === FRONT_DOOR)) {
      throw new Error(`a service is named ${FRONT_DOOR}, the name of the front door this plugin adds — rename the service`);
    }

    const prefixes = publicPrefixesOf(ctx);
    for (const root of roots) {
      if ((prefixes.get(root.name) ?? []).length === 0) {
        ctx.log('info', `${root.name}: no actor reaches an endpoint in a workflow — every path needs authorization`);
      }
    }

    const maxConnections = ctx.config.options.maxDownstreamConnections;
    // The catch-all is a per-service setting (E1): at most one exposed workload may carry it.
    const catchAll = roots.filter((root) => ctx.serviceConfig[root.serviceId]?.options.catchAll === true);
    if (catchAll.length > 1) {
      throw new Error(`catchAll is set on ${catchAll.map((root) => root.name).join(', ')} — only one workload can be served at /`);
    }
    const cookiePrefixes = cookiePrefixesOf(roots, ctx.serviceConfig, catchAll[0]?.name, ctx.log);
    await ctx.workspace.write(EDGE_TEMPLATE, EDGE_YAML);
    await ctx.workspace.write(
      EDGE_VALUES,
      EDGE_VALUES_YAML(graph, prefixes, {
        maxConnections: typeof maxConnections === 'number' ? maxConnections : 1024,
        catchAll: catchAll[0]?.name,
        cookiePrefixes,
        hosts: hostsOf(ctx.config.options.hosts),
      }),
    );

    // io.genara.helm rewrites its checklist every run; this section has to follow every run.
    const checklistPath = `${CHART_ROOT}/GENESIS-CHECKLISTE.md`;
    const checklist = await ctx.workspace.read(checklistPath);
    if (checklist !== null && !checklist.includes('## Front door (io.genara.envoy)')) {
      await ctx.workspace.write(checklistPath, checklist + CHECKLIST_ENTRY);
    }
  },
});
