import { effectiveAccess, ownerServiceOf, WORLD_ACTOR_NAME, type CallAccess } from '@genara-io/model';

/** The name of the actor every project has that makes an endpoint public. */
export const WORLD_ACTOR_REF: string = WORLD_ACTOR_NAME;

/** Structural, so `ctx.specData` and a plugin's narrowed spec both fit. */
export type AccessSource = Parameters<typeof effectiveAccess>[0] & {
  services?: Readonly<Record<string, { name: string }>>;
  endpoints: Readonly<Record<string, { method: string; path: string; serviceId: string }>>;
};

/** One endpoint a runtime guard must close: who may call it, by token identity, role or any valid token. */
export type ProtectedEndpoint = {
  endpointId: string;
  /** As in the spec: `GET`, `POST`, … */
  method: string;
  /** As in the spec, e.g. `/invoices/:id`. */
  path: string;
  /** The services that may call it, by name, its own too when one of its endpoints or functions does; sorted, unique. */
  actors: string[];
  /** The roles that may call it; sorted, unique. */
  roles: string[];
  /** Any valid token may call. */
  authenticated: boolean;
};

function buildProtectedEndpoint(
  endpointId: string,
  endpoint: AccessSource['endpoints'][string],
  calls: CallAccess[],
  callsItself: boolean,
  spec: AccessSource,
): ProtectedEndpoint | undefined {
  // Only World opens an endpoint. Without a caller, or with a tool alone (no guard can name one), nobody is let in.
  if (calls.some((call) => call.actorType === 'PUBLIC')) return undefined;
  const callers = calls.flatMap((call) => (call.actorType === 'SERVICE' ? [call.actorRef] : []));
  const actors = (callsItself ? [...callers, endpoint.serviceId] : callers).flatMap((serviceId) => {
    const name = spec.services?.[serviceId]?.name;
    return name === undefined ? [] : [name];
  });
  const roles = calls.filter((call) => call.actorType === 'ROLE').map((call) => call.actorRef);
  return {
    endpointId,
    method: endpoint.method,
    path: endpoint.path,
    actors: [...new Set(actors)].sort(),
    roles: [...new Set(roles)].sort(),
    authenticated: calls.some((call) => call.actorType === 'AUTHENTICATED'),
  };
}

/**
 * The endpoints of a service a runtime guard must close, sorted by path, then method.
 * Every endpoint is closed but for its connections; one World may call is public and left out.
 */
export function collectProtectedEndpoints(spec: AccessSource, serviceId: string): ProtectedEndpoint[] {
  const { calls } = effectiveAccess(spec);
  // effectiveAccess leaves a call within one service out, yet over HTTP the guard meets it as any other.
  const ownCalls = new Set(Object.values(spec.connections ?? {}).flatMap(({ from, to }) => (to.type === 'endpoint' && ownerServiceOf(from, spec) === serviceId ? [to.id] : [])));
  const result: ProtectedEndpoint[] = [];
  for (const [endpointId, endpoint] of Object.entries(spec.endpoints ?? {})) {
    if (endpoint.serviceId !== serviceId) continue;
    const found = buildProtectedEndpoint(
      endpointId,
      endpoint,
      calls.filter((call) => call.endpointId === endpointId),
      ownCalls.has(endpointId),
      spec,
    );
    if (found !== undefined) result.push(found);
  }
  // Sorted so generated guards land in the same order on every run.
  return result.sort((left, right) => left.path.localeCompare(right.path) || left.method.localeCompare(right.method));
}
