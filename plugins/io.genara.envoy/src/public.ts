import type { PluginContext } from '@genara-io/plugin-sdk';

// Up to the first parameter segment: /customers/:id is public under /customers.
export const prefixOf = (path: string): string => {
  const fixed: string[] = [];
  for (const segment of path.split('/').filter(Boolean)) {
    if (segment.startsWith(':') || segment.startsWith('{')) break;
    fixed.push(segment);
  }
  return `/${fixed.join('/')}`;
};

/** Endpoint paths an actor reaches in a workflow, per service name — the public prefixes (decision 2026-10-04). An actor's arrow into a whole service makes all of it public, "/" (decision 2026-11-26). */
export function publicPrefixesOf(ctx: Pick<PluginContext, 'specData'>): Map<string, string[]> {
  const endpoints = ctx.specData.endpoints ?? {};
  const services = ctx.specData.services ?? {};
  const prefixes = new Map<string, Set<string>>();

  for (const workflow of Object.values(ctx.specData.workflows ?? {})) {
    const elements = workflow.elements ?? {};
    for (const connector of Object.values(workflow.connectors ?? {})) {
      const origin = elements[connector.originId];
      const target = elements[connector.destinationId];
      if (origin?.type !== 'actor') continue;
      if (target?.type === 'service') {
        const whole = services[target.serviceId];
        if (!whole) continue;
        const wholeSet = prefixes.get(whole.name) ?? new Set<string>();
        wholeSet.add('/');
        prefixes.set(whole.name, wholeSet);
        continue;
      }
      if (target?.type !== 'endpoint') continue;
      const endpoint = endpoints[target.endpointId];
      const service = endpoint ? services[endpoint.serviceId] : undefined;
      if (!endpoint || !service) continue;
      const set = prefixes.get(service.name) ?? new Set<string>();
      set.add(prefixOf(endpoint.path));
      prefixes.set(service.name, set);
    }
  }

  return new Map(
    [...prefixes.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, set]) => [name, [...set].sort()]),
  );
}
