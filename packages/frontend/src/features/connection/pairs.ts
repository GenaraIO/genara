import { ONE_WAY_TYPES, pairAllowed, type ElementType } from "@genara-io/model";

type Typed = { type: ElementType };

/**
 * The direction a pair is connected in, as the server takes it: as given when allowed, turned when only the other way is
 * allowed and one end sits at one end only (a database, a cron job, an actor); undefined when the pair cannot be connected.
 */
export function orientPair<T extends Typed>(from: T, to: T): { from: T; to: T } | undefined {
  if (pairAllowed(from.type, to.type)) return { from, to };
  const oneWay = ONE_WAY_TYPES.includes(from.type) || ONE_WAY_TYPES.includes(to.type);
  return oneWay && pairAllowed(to.type, from.type) ? { from: to, to: from } : undefined;
}

/** Kinds that may call a service's endpoints and functions: what "grant everything" takes as its caller. */
export const BULK_CALLER_TYPES: readonly ElementType[] = ["endpoint", "function", "actor", "externalTool"];
