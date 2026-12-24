import { effectiveAccess, WORLD_ACTOR_NAME, type CallAccess } from '@genara-io/model';

/** The name of the actor every project has that makes an endpoint public. */
export const WORLD_ACTOR_REF = WORLD_ACTOR_NAME;

/** Structural, so `ctx.specData` and a plugin's narrowed spec both fit. */
export type AccessSource = Parameters<typeof effectiveAccess>[0] & {
  services?: Readonly<Record<string, { name: string }>>;
  endpoints: Readonly<Record<string, { method: string; path: string; serviceId: string; denyAll?: boolean }>>;
};

/** One endpoint a runtime guard must close: who may call it, by token identity, role or any valid token. */
export type ProtectedEndpoint = {
  endpointId: string;
  /** As in the spec: `GET`, `POST`, … */
  method: string;
  /** As in the spec, e.g. `/invoices/:id`. */
  path: string;
  /** The services that may call it, by name; sorted, unique. */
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
  calledByTool: boolean,
  spec: AccessSource,
): ProtectedEndpoint | undefined {
  if (calls.some((call) => call.actorType === 'PUBLIC')) return undefined;
  // Any caller protects the endpoint, a tool too (it grants nobody a guard can name). So does the deny-all marker.
  if (calls.length === 0 && !calledByTool && endpoint.denyAll !== true) return undefined;
  const actors = calls.flatMap((call) => {
    if (call.actorType !== 'SERVICE') return [];
    const name = spec.services?.[call.actorRef]?.name;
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
 * An endpoint no caller is connected to, or one World may call, is public and left out, unless it carries the deny-all
 * marker (`denyAll`), which protects it and grants nobody but its connections.
 */
export function collectProtectedEndpoints(spec: AccessSource, serviceId: string): ProtectedEndpoint[] {
  const { calls, toolCalls } = effectiveAccess(spec);
  const result: ProtectedEndpoint[] = [];
  for (const [endpointId, endpoint] of Object.entries(spec.endpoints ?? {})) {
    if (endpoint.serviceId !== serviceId) continue;
    const found = buildProtectedEndpoint(
      endpointId,
      endpoint,
      calls.filter((call) => call.endpointId === endpointId),
      toolCalls.some((call) => call.endpointId === endpointId),
      spec,
    );
    if (found !== undefined) result.push(found);
  }
  // Sorted so generated guards land in the same order on every run.
  return result.sort((left, right) => left.path.localeCompare(right.path) || left.method.localeCompare(right.method));
}
