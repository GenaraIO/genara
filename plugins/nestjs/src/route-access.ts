import { buildAppUnits, collectProtectedEndpoints, HELPERS, type PluginContext } from '@genara-io/plugin-sdk';

/** Who may call a route, as the connections of the model say it. */
export type RouteAccess = { kind: 'public' } | { kind: 'signedIn' } | { kind: 'callers'; roles: string[]; services: string[] } | { kind: 'closed' };

/** The name of an app in a token, by service: the audience, and the service that calls. The services of a workload share one. */
export const buildTokenNames = (ctx: PluginContext): Map<string, string> =>
  new Map(buildAppUnits(ctx).flatMap((app) => app.serviceIds.map((id) => [id, HELPERS.kebab(app.name)] as const)));

/** The access of every endpoint of a service that has a route, by endpoint. */
export function listRouteAccess(ctx: PluginContext, serviceId: string): Map<string, RouteAccess> {
  const { services, endpoints } = ctx.specData;
  const inner = new Set(ctx.sharedApps?.[serviceId]?.innerEndpointIds);
  const byName = new Map([...buildTokenNames(ctx)].map(([id, tokenName]) => [services[id]!.name, tokenName]));
  const rules = new Map(collectProtectedEndpoints(ctx.specData, serviceId).map((rule) => [rule.endpointId, rule]));
  const access = new Map<string, RouteAccess>();
  for (const [id, endpoint] of Object.entries(endpoints ?? {})) {
    if (endpoint.serviceId !== serviceId || inner.has(id)) continue;
    const rule = rules.get(id);
    if (rule === undefined) access.set(id, { kind: 'public' });
    else if (rule.authenticated) access.set(id, { kind: 'signedIn' });
    else if (rule.roles.length + rule.actors.length === 0) access.set(id, { kind: 'closed' });
    else access.set(id, { kind: 'callers', roles: rule.roles, services: [...new Set(rule.actors.map((name) => byName.get(name) ?? HELPERS.kebab(name)))].sort() });
  }
  return access;
}

/**
 * Whether the routes need a check: one of them asks for a role or a signed-in caller. Without such a route an app stays
 * without a check, also when other services call it: a program on one machine, such as a local tool, has no issuer.
 */
export const asksForToken = (routes: Iterable<RouteAccess>): boolean =>
  [...routes].some((access) => access.kind === 'signedIn' || (access.kind === 'callers' && access.roles.length > 0));

/** Who may call, for a line of the README: `role admin or service billing`. */
export function describeAccess(access: RouteAccess): string {
  if (access.kind === 'public') return 'open to anyone';
  if (access.kind === 'signedIn') return 'any valid token';
  if (access.kind === 'closed') return 'closed, no connection lets anyone in';
  return [...access.roles.map((role) => `role \`${role}\``), ...access.services.map((service) => `service \`${service}\``)].join(' or ');
}
