/** The NAMED_ACTOR ref the spec offers for every caller: an endpoint World may call is public. */
export const WORLD_ACTOR_REF = 'World';

/** Structural, so `ctx.specData` and a plugin's narrowed spec both fit. */
export type AccessSource = {
  services?: Readonly<Record<string, { name: string }>>;
  endpoints?: Readonly<Record<string, { method: string; path: string; serviceId: string }>>;
  accessControlAllowList?: Readonly<Record<string, AccessRule>>;
};

export type AccessRule = { endpointId: string; actorType: string; actorRef: string; allowed: boolean };

/** One endpoint a runtime guard must close: who may call it, by token identity, role or any valid token. */
export type ProtectedEndpoint = {
  endpointId: string;
  /** As in the spec: `GET`, `POST`, … */
  method: string;
  /** As in the spec, e.g. `/invoices/:id`. */
  path: string;
  /** SERVICE entries as the service's name, NAMED_ACTOR entries as written; sorted, unique. */
  actors: string[];
  /** ROLE entries; sorted, unique. */
  roles: string[];
  /** An allowed AUTHENTICATED entry: any valid token may call. */
  authenticated: boolean;
};

const isWorld = (rule: AccessRule): boolean => rule.actorType === 'NAMED_ACTOR' && rule.actorRef === WORLD_ACTOR_REF;
// project-specification-ts isDenyAllEntry, on the structural rule.
const isDenyAll = (rule: AccessRule): boolean => rule.actorType === 'AUTHENTICATED' && !rule.allowed;

function buildProtectedEndpoint(endpointId: string, method: string, path: string, rules: AccessRule[], spec: AccessSource): ProtectedEndpoint | undefined {
  const allowed = rules.filter((rule) => rule.allowed);
  if (allowed.some(isWorld)) return undefined;
  // Any other allowed entry protects, even one naming a service that no longer exists: it then grants nobody.
  if (allowed.length === 0 && !rules.some(isDenyAll)) return undefined;
  const actors = allowed.flatMap((rule) => {
    if (rule.actorType === 'NAMED_ACTOR') return [rule.actorRef];
    if (rule.actorType !== 'SERVICE') return [];
    const name = spec.services?.[rule.actorRef]?.name;
    return name === undefined ? [] : [name];
  });
  const roles = allowed.filter((rule) => rule.actorType === 'ROLE').map((rule) => rule.actorRef);
  return {
    endpointId,
    method,
    path,
    actors: [...new Set(actors)].sort(),
    roles: [...new Set(roles)].sort(),
    authenticated: allowed.some((rule) => rule.actorType === 'AUTHENTICATED'),
  };
}

/**
 * The endpoints of a service a runtime guard must close, sorted by path, then method.
 * An endpoint without entries, or one World may call, is public and left out.
 * An allowed entry protects the endpoint and grants its actor; a not-allowed entry neither grants nor protects,
 * except the deny-all marker (AUTHENTICATED, not allowed), which protects and grants nobody.
 */
export function collectProtectedEndpoints(spec: AccessSource, serviceId: string): ProtectedEndpoint[] {
  const rules = Object.values(spec.accessControlAllowList ?? {});
  const result: ProtectedEndpoint[] = [];
  for (const [endpointId, endpoint] of Object.entries(spec.endpoints ?? {})) {
    if (endpoint.serviceId !== serviceId) continue;
    const own = rules.filter((rule) => rule.endpointId === endpointId);
    const found = buildProtectedEndpoint(endpointId, endpoint.method, endpoint.path, own, spec);
    if (found !== undefined) result.push(found);
  }
  // Sorted so generated guards land in the same order on every run.
  return result.sort((left, right) => left.path.localeCompare(right.path) || left.method.localeCompare(right.method));
}
