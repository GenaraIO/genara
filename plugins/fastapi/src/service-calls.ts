import { type AppUnit, buildAppUnits, HELPERS, type PluginContext, rendersService, type ResolvedEndpoint, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { asksForToken, listRouteAccess } from './route-access.js';

/** The endpoints of one service that another service calls over HTTP. */
export type ServiceCalls = {
  service: string;
  /** The variable with the address of the app the service runs in, spelled as Helm and Docker Compose spell it. */
  urlKey: string;
  /** The name of that app in a token, or undefined when it asks for none. */
  audience: string | undefined;
  /** What stands in front of its routes in the app of a workload. */
  prefix: string;
  /** All endpoints of the service: names given over them stay the same when another call is added. */
  all: ResolvedEndpoint[];
  /** The ones the connections lead to. */
  called: ResolvedEndpoint[];
  /** Those of them a route of this service calls: the call goes on for the user. What only functions call, the service calls as itself. */
  forUser: ReadonlySet<string>;
};

export type CallVariable = { key: string; description: string; isSecret: boolean };

const TOKEN_VARIABLES: CallVariable[] = [
  { key: 'AUTH_TOKEN_URL', description: 'The token endpoint of the issuer; this app gets its tokens for other services there.', isSecret: false },
  { key: 'AUTH_CLIENT_SECRET', description: 'The secret of this app at the token endpoint.', isSecret: true },
];

/** Whether an app asks its callers for a token: a framework that checks them renders it, and one of its routes needs a check. */
const isChecked = (ctx: PluginContext, app: AppUnit): boolean =>
  app.serviceIds.some(
    (id) =>
      ctx.plugins.all().some(({ manifest }) => manifest.contributes.enforcesAccess?.includes('ROLE') === true && rendersService(ctx, manifest.id, id)) &&
      asksForToken(listRouteAccess(ctx, id).values()),
  );

/** The calls that leave a service for one of another app, a list per service it calls, as the connections say it. */
export function planServiceCalls(ctx: PluginContext, serviceId: string): ServiceCalls[] {
  const { services, endpoints, functions, connections } = ctx.specData;
  const apps = new Map(buildAppUnits(ctx).flatMap((app) => app.serviceIds.map((id) => [id, app] as const)));
  const called = new Map<string, Set<string>>();
  const forUser = new Set<string>();
  for (const { from, to } of Object.values(connections ?? {})) {
    if (to.type !== 'endpoint' || (from.type !== 'endpoint' && from.type !== 'function')) continue;
    const caller = (from.type === 'endpoint' ? endpoints : functions)?.[from.id]?.serviceId;
    const callee = endpoints?.[to.id]?.serviceId;
    if (caller !== serviceId || callee === undefined || !services[callee] || apps.get(callee) === apps.get(serviceId)) continue;
    called.set(callee, (called.get(callee) ?? new Set()).add(to.id));
    if (from.type === 'endpoint') forUser.add(to.id);
  }
  return [...called]
    .map(([id, ids]) => {
      const { name } = services[id]!;
      const app = apps.get(id)!;
      const all = resolveServiceEndpoints(ctx.specData, id);
      return {
        service: name,
        urlKey: `${HELPERS.kebab(app.name).toUpperCase().replaceAll('-', '_')}_URL`,
        audience: isChecked(ctx, app) ? HELPERS.kebab(app.name) : undefined,
        prefix: app.grouped ? HELPERS.kebab(name) : '',
        all,
        called: all.filter((endpoint) => ids.has(endpoint.id)),
        forUser: new Set([...ids].filter((endpointId) => forUser.has(endpointId))),
      };
    })
    .sort((left, right) => (left.service < right.service ? -1 : 1));
}

/** Whether one of the calls that need a token goes on for a user. */
export const namesUsers = (calls: ServiceCalls[]): boolean => calls.some(({ audience, forUser }) => audience !== undefined && forUser.size > 0);

/** Whether the service makes one of them as itself. */
export const actsAlone = (calls: ServiceCalls[]): boolean => calls.some(({ audience, called, forUser }) => audience !== undefined && called.length > forUser.size);

/** The variables the calls of a service read, without the ones the model has already. */
export function listCallVariables(ctx: PluginContext, serviceId: string, calls: ServiceCalls[]): CallVariable[] {
  const { variables, variableServiceAssociations } = ctx.specData;
  const known = new Set(
    Object.values(variableServiceAssociations ?? {}).flatMap((association) => {
      const variable = association.serviceId === serviceId ? variables?.[association.variableId] : undefined;
      return variable === undefined ? [] : [HELPERS.constant(variable.name)];
    }),
  );
  const addresses = new Map(calls.map(({ urlKey, service }) => [urlKey, { key: urlKey, description: `The address of ${service}.`, isSecret: false }]));
  const tokens = calls.some(({ audience }) => audience !== undefined) ? TOKEN_VARIABLES : [];
  return [...addresses.values(), ...tokens].filter(({ key }) => !known.has(key)).sort((left, right) => (left.key < right.key ? -1 : 1));
}

/** The variables for tokens a person has to add: with genara/spire the certificate replaces the secret, and an app that calls nobody for a user gets no token. */
export const listMissingTokenKeys = (ctx: PluginContext, variables: CallVariable[], isUserNamed: boolean): string[] => {
  const replaced = ctx.plugins.has('genara/spire') ? ['AUTH_CLIENT_SECRET', ...(isUserNamed ? [] : ['AUTH_TOKEN_URL'])] : [];
  return variables.map(({ key }) => key).filter((key) => key.startsWith('AUTH_') && !replaced.includes(key));
};
