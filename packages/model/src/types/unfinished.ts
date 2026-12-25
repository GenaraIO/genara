import type { ActorIdentity } from "./actor";
import { refKey, type ElementRef, type ElementType } from "./element-ref";

/**
 * Why an element looks forgotten: nothing is connected to it in the way it is meant for. An event is half done when only
 * one side of it exists (`unheard`: nobody receives it, `unsent`: nobody sends it). The longest lists come last.
 */
export const UNFINISHED_REASONS = [
  "actor",
  "cronJob",
  "event",
  "unheard",
  "unsent",
  "database",
  "externalTool",
  "service",
  "function",
  "endpoint",
] as const;
export type UnfinishedReason = (typeof UNFINISHED_REASONS)[number];

type Pair = { from: ElementRef; to: ElementRef };

/** What the rule reads: the elements, the services with whether they have any endpoint or function, and the connections. */
export type UnfinishedSource = {
  /** `builtIn`: an actor every project has. Not using it says nothing. */
  elements: Iterable<{ ref: ElementRef; builtIn?: boolean }>;
  services: Iterable<{ id: string; isEmpty: boolean }>;
  connections: Iterable<Pair>;
};

/** What nothing is connected to yet, by `<type>:<id>` as refKey writes it, a service without content by `service:<id>`. */
export function findUnfinished({ elements, services, connections }: UnfinishedSource): Map<string, UnfinishedReason> {
  const calls = new Set<string>();
  const called = new Set<string>();
  const tools = new Set<string>();
  for (const { from, to } of connections) {
    calls.add(refKey(from));
    called.add(refKey(to));
    for (const end of [from, to]) if (end.type === "externalTool") tools.add(end.id);
  }
  const reasonOf: Record<ElementType, (ref: ElementRef, key: string, builtIn: boolean) => UnfinishedReason | undefined> = {
    endpoint: (_, key) => (called.has(key) ? undefined : "endpoint"),
    function: (_, key) => (called.has(key) ? undefined : "function"),
    database: (_, key) => (called.has(key) ? undefined : "database"),
    actor: (_, key, builtIn) => (builtIn || calls.has(key) ? undefined : "actor"),
    cronJob: (_, key) => (calls.has(key) ? undefined : "cronJob"),
    externalTool: (ref) => (tools.has(ref.id) ? undefined : "externalTool"),
    event: (_, key) => (calls.has(key) ? (called.has(key) ? undefined : "unsent") : called.has(key) ? "unheard" : "event"),
  };
  const found = new Map<string, UnfinishedReason>();
  for (const service of services) if (service.isEmpty) found.set(`service:${service.id}`, "service");
  for (const { ref, builtIn = false } of elements) {
    const key = refKey(ref);
    const reason = reasonOf[ref.type](ref, key, builtIn);
    if (reason) found.set(key, reason);
  }
  return found;
}

type SpecParts = {
  connections?: Record<string, Pair>;
  services?: Record<string, unknown>;
  endpoints?: Record<string, { serviceId: string }>;
  functions?: Record<string, { serviceId?: string }>;
  events?: Record<string, unknown>;
  cronJobs?: Record<string, unknown>;
  databases?: Record<string, unknown>;
  externalTools?: Record<string, unknown>;
  actors?: Record<string, { identity: ActorIdentity }>;
};

/** The same for a project specification. */
export function findUnfinishedIn(spec: SpecParts): Map<string, UnfinishedReason> {
  const refs = (type: ElementType, entries: Record<string, unknown> | undefined) => Object.keys(entries ?? {}).map((id) => ({ ref: { type, id } }));
  const filled = new Set([...Object.values(spec.endpoints ?? {}), ...Object.values(spec.functions ?? {})].map((part) => part.serviceId));
  return findUnfinished({
    elements: [
      ...Object.entries(spec.actors ?? {}).map(([id, actor]) => ({ ref: { type: "actor" as const, id }, builtIn: actor.identity.kind !== "role" })),
      ...refs("cronJob", spec.cronJobs),
      ...refs("event", spec.events),
      ...refs("database", spec.databases),
      ...refs("externalTool", spec.externalTools),
      ...refs("function", spec.functions),
      ...refs("endpoint", spec.endpoints),
    ],
    services: Object.keys(spec.services ?? {}).map((id) => ({ id, isEmpty: !filled.has(id) })),
    connections: Object.values(spec.connections ?? {}),
  });
}
