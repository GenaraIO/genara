import { effectiveAccess, HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import { asksForToken, buildTokenNames, listRouteAccess, type RouteAccess } from './route-access.js';

export type CheckVariable = { key: string; description: string };

/** What a service checks: the name its tokens are for, who may call each endpoint, and the variables the model lacks. */
export type ServiceCheck = { audience: string; routes: Map<string, RouteAccess>; missing: CheckVariable[] };

/** Where the tokens of a checked service come from. */
const CHECK_VARIABLES: CheckVariable[] = [
  { key: 'AUTH_ISSUER', description: 'The issuer of the access tokens, exactly as their claim iss names it.' },
  { key: 'AUTH_JWKS_URL', description: 'The address of the public keys of the issuer (JWKS).' },
];

/** The check of a service, or undefined when no route asks for a role or a signed-in caller. */
export function planServiceCheck(ctx: PluginContext, serviceId: string): ServiceCheck | undefined {
  const routes = listRouteAccess(ctx, serviceId);
  if (!asksForToken(routes.values())) return undefined;
  const { variables, variableServiceAssociations } = ctx.specData;
  const known = new Set(
    Object.values(variableServiceAssociations ?? {}).flatMap((association) => {
      const variable = association.serviceId === serviceId ? variables?.[association.variableId] : undefined;
      return variable === undefined ? [] : [HELPERS.constant(variable.name)];
    }),
  );
  return { audience: buildTokenNames(ctx).get(serviceId)!, routes, missing: CHECK_VARIABLES.filter(({ key }) => !known.has(key)) };
}

/** Says what the model leaves open about a checked service. */
export function reportGaps(ctx: PluginContext, serviceName: string, { routes, missing }: ServiceCheck): void {
  if (missing.length > 0) {
    ctx.log('warn', `${serviceName}: starts only with ${missing.map(({ key }) => key).join(', ')}, which the model does not have; add these variables to it, for the identity provider the tokens come from`);
  }
  const called = new Set(effectiveAccess(ctx.specData).toolCalls.map((call) => call.endpointId));
  const closed = [...routes].filter(([id, access]) => access.kind === 'closed' && called.has(id)).map(([id]) => `${ctx.specData.endpoints[id]!.method} ${ctx.specData.endpoints[id]!.path}`);
  if (closed.length > 0) ctx.log('warn', `${serviceName}: only an external tool calls ${closed.sort().join(', ')}, and no token names a tool, so the app refuses the call; connect World to open the route`);
}
