import { effectiveAccess, type PluginContext } from '@genara-io/plugin-sdk';

// Up to the first parameter segment: /customers/:id is public under /customers.
export const prefixOf = (path: string): string => {
  const fixed: string[] = [];
  for (const segment of path.split('/').filter(Boolean)) {
    if (segment.startsWith(':') || segment.startsWith('{')) break;
    fixed.push(segment);
  }
  return `/${fixed.join('/')}`;
};

/**
 * Endpoint paths the public actor (World) may call, per service name: the public prefixes (decision 2026-10-04). A role or
 * any signed-in caller needs its token at the service, so its paths stay behind authorization.
 */
export function publicPrefixesOf(ctx: Pick<PluginContext, 'specData'>): Map<string, string[]> {
  const endpoints = ctx.specData.endpoints ?? {};
  const services = ctx.specData.services ?? {};
  const prefixes = new Map<string, Set<string>>();

  for (const call of effectiveAccess(ctx.specData).calls) {
    if (call.actorType !== 'PUBLIC') continue;
    const endpoint = endpoints[call.endpointId];
    const service = endpoint ? services[endpoint.serviceId] : undefined;
    if (!endpoint || !service) continue;
    const set = prefixes.get(service.name) ?? new Set<string>();
    set.add(prefixOf(endpoint.path));
    prefixes.set(service.name, set);
  }

  return new Map(
    [...prefixes.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, set]) => [name, [...set].sort()]),
  );
}
