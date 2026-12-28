import { cronJobLayout, effectiveAccess, ownerServiceOf, type ProjectSpecification } from '@genara-io/model';

import type { PluginContext } from './context.js';
import { pickElementIds } from './elements.js';
import { HELPERS } from './render/placeholders.js';
import {
  BUCKETS_PLUGIN,
  DATABASES_PLUGIN,
  bucketLayout,
  databaseLayout,
  usesOf,
  type PhysicalResource,
  type ResourceUse,
} from './databases.js';

/**
 * The derived deployment graph — one place, so every downstream plugin answers from the same
 * numbers instead of recomputing them.
 *
 * WARUM DAS HIER IM SDK LIEGT UND NICHT MEHR IN genara/helm-chart (verlegt 2026-08-26):
 * fuenf Plugins (argocd-app, compose-backend, observability, openbao-secrets,
 * zero-trust-netpol) importierten diese Datei zur LAUFZEIT aus dem helm-chart-Paket. Ansage des
 * Nutzers: Plugins duerfen sich untereinander nicht importieren, um auszufuehren -- kein Plugin
 * darf ein Werkzeug exportieren, das ein anderes benutzt (devDependencies bleiben erlaubt, dort
 * beweisen die Tests die Integritaet des zusammengesetzten Stapels).
 *
 * Der frueher hier notierte Grund fuer den Cross-Plugin-Export bleibt inhaltlich gueltig und ist
 * genau deshalb der Grund fuer diesen Ort: die Alternativen waeren gewesen, den Graphen in die
 * values.yaml des Charts zu schreiben und zurueckzuparsen (ein YAML-Rundlauf, der die Typen
 * verliert) oder die Herleitung fuenfmal zu kopieren (genau die Drift, gegen die das
 * Plugin-Modell existiert). Beide Nachteile bleiben vermieden -- die Herleitung steht weiter
 * genau einmal, nur jetzt in der Bibliothek, die alle Plugins ohnehin haben, statt in einem
 * Geschwister-Plugin.
 *
 * WHAT THE SPEC ACTUALLY CARRIES, and what it does not. ProjectSpecification 13 has `services`
 * (name + technology), `endpoints`, `connections`, `variables` +
 * `variableServiceAssociations`, and a project `slug`. It has NO port, NO replica count, NO
 * `calls`, NO `exposedAt`, NO `database` flag. Rather than quietly adding fields to the spec
 * (`.claude/CLAUDE.md` §4: a k3s term leaking into the spec is a defect — `needsAuthentikHostAlias`
 * is the recorded example), each of those is answered from something that already exists:
 *
 *   • edges      — the calls effectiveAccess derives from the connections: one per (endpoint, calling
 *                  service). It sits at the CALLEE while producing rules at both ends. That inversion
 *                  is why this is computed, not templated.
 *   • database   — a connection into a database that a plugin lays out (contributes.databaseLayout).
 *   • exposed    — graph roots: a service with endpoints, or one whose function an actor calls, that no
 *                  other service is allowed to call is an entry point. Derived, and it is also the seed the reachability pass needs.
 *   • port /
 *     replicas   — declared plugin OPTIONS (manifest `contributes.options`), so they are
 *                  schema-validated, have defaults and show up in the UI.
 *   • domain /
 *     trustDomain— NEITHER. They are Helm parameters the platform injects at sync time, exactly as
 *                  deployment-config/app-argocd receives them today. The chart ships empty
 *                  defaults and the checklist names them.
 */

export type Edge = {
  from: string;
  to: string;
  path: string;
  /** Only `token` exists today: every edge the spec can express carries an actor. */
  kind: 'token';
  /**
   * True when `from` is the public actor ("World") rather than a workload. Such a caller is never in
   * `names`, is excluded from `called` (an external caller doesn't disqualify its target from being
   * `exposed`), and is exempt from validate()'s ERR_EDGE_ACTOR_UNKNOWN check. A role or any signed-in
   * caller is a claim in a token, not a caller on the network: no edge.
   */
  external?: boolean;
};

/** One secret that reaches the container as a file instead of an env var. */
export type SecretFile = { key: string; fileName: string; path: string };

export type Workload = {
  serviceId: string;
  name: string;
  port: number;
  replicas: number;
  /** capability:database — a connection reaches a laid-out database. */
  database: boolean;
  /** The databases its connections reach, with the effective level; empty unless a plugin lays them out (contributes.databaseLayout, or genara/databases). */
  databases: ResourceUse[];
  /** The buckets its connections reach; empty without genara/buckets. */
  buckets: ResourceUse[];
  /** A graph root: nothing in the spec is allowed to call it, so it is the way in. */
  exposed: boolean;
  /** Only cron jobs start its functions: no endpoint, no event it receives, no function another service calls, so nothing needs a running pod. */
  cronOnly: boolean;
  /** Secret KEY names. Same string as the env var and as the KV property — see keyOf(). */
  secrets: string[];
  /** File variables: the env var `key` holds the `path` the deployment mounts the file at; `fileName` is also the KV property. */
  secretFiles: SecretFile[];
  /** Plaintext variables: env var name to the value for this service (its own value, else the project default). */
  env: Record<string, string>;
};

/** An external tool of the spec: not a workload of ours, so it is no entry of `workloads` and no node of `edges`. */
export type GraphTool = { id: string; name: string; description?: string; installedBy: string[] };

/** A connection into or out of a tool, by name. A tool is never an edge of `edges`, so no network rule follows from it. */
export type ToolEdge = {
  from: string;
  fromKind: 'service' | 'actor' | 'tool';
  to: string;
  toKind: 'service' | 'tool';
  /** The manifest endpoint a connection into a tool names; absent for the tool as a whole. */
  endpointKey?: string;
  /** The path a connection out of a tool calls; '*' for a function. */
  path: string;
};

export type Finding = { severity: 'error' | 'warning'; code: string; message: string };

export type Graph = {
  /** Business namespace. The project slug is the spec's own stable key — nothing invented. */
  namespace: string;
  project: string;
  slug: string;
  workloads: Workload[];
  /** Physical databases laid out by contributes.databaseLayout plugins, or all with genara/databases; empty without either. */
  databases: PhysicalResource[];
  buckets: PhysicalResource[];
  edges: Edge[];
  /** The external tools of the spec with the plugins installed on them; empty when the spec has none. */
  tools: GraphTool[];
  /** The connections into and out of tools, kept apart from `edges`. */
  toolEdges: ToolEdge[];
  unreachable: string[];
  findings: Finding[];
};


const DEFAULT_BASE_PORT = 3000;
const DEFAULT_REPLICAS = 1;

/**
 * The one function that turns a declared name into a key. KV property, env var and the chart's
 * `workloads[].secrets` entry are all THIS string — that is the triple name match from
 * plugins/META-TEMPLATE.md §3, and it holds by construction because there is one function, not
 * three conventions. genara/openbao-secrets imports it for the HCL side.
 */
export const keyOf = (variableName: string): string => HELPERS.constant(variableName);

const numberOption = (ctx: PluginContext, key: string, fallback: number): number => {
  const value = ctx.config.options[key];
  return typeof value === 'number' ? value : fallback;
};

/**
 * The databases the stack lays out; undefined when no plugin lays out any. genara/databases (old pins) lays out all of them,
 * else every plugin declaring `contributes.databaseLayout` lays out those of its kinds its installation reaches.
 */
function collectDatabaseLayout(ctx: PluginContext): PhysicalResource[] | undefined {
  if (ctx.plugins.has(DATABASES_PLUGIN)) return databaseLayout(ctx.specData);
  const owners = ctx.plugins.all().filter((plugin) => plugin.manifest.contributes?.databaseLayout);
  if (owners.length === 0) return undefined;
  const byId = new Map<string, PhysicalResource>();
  for (const owner of owners) {
    const kinds: string[] = owner.manifest.contributes?.databaseLayout?.kinds ?? [];
    for (const database of databaseLayout(ctx.specData, owner.id)) {
      if (kinds.includes(database.kind ?? '')) byId.set(database.id, database);
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function secretsOf(ctx: PluginContext): Map<string, string[]> {
  const variables = ctx.specData.variables ?? {};
  const byService = new Map<string, string[]>();

  for (const association of Object.values(ctx.specData.variableServiceAssociations ?? {})) {
    const variable = variables[association.variableId];
    if (!variable || variable.kind !== 'secret') continue;
    const existing = byService.get(association.serviceId) ?? [];
    existing.push(keyOf(variable.name));
    byService.set(association.serviceId, existing);
  }

  for (const [serviceId, keys] of byService) {
    byService.set(serviceId, [...new Set(keys)].sort());
  }
  return byService;
}

/** Where the deployment mounts a workload's secret files. */
export const secretFilesDir = (workloadName: string): string => `/etc/${workloadName}-secrets`;

function secretFilesOf(ctx: PluginContext): Map<string, { key: string; fileName: string }[]> {
  const variables = ctx.specData.variables ?? {};
  const byService = new Map<string, { key: string; fileName: string }[]>();

  for (const association of Object.values(ctx.specData.variableServiceAssociations ?? {})) {
    const variable = variables[association.variableId];
    if (!variable || variable.kind !== 'file' || !variable.fileName) continue;
    const existing = byService.get(association.serviceId) ?? [];
    if (!existing.some((entry) => entry.key === keyOf(variable.name))) existing.push({ key: keyOf(variable.name), fileName: variable.fileName });
    byService.set(association.serviceId, existing);
  }

  for (const [serviceId, files] of byService) {
    byService.set(serviceId, files.sort((a, b) => a.key.localeCompare(b.key)));
  }
  return byService;
}

function envOf(ctx: PluginContext): Map<string, Record<string, string>> {
  const variables = ctx.specData.variables ?? {};
  const byService = new Map<string, Record<string, string>>();

  for (const association of Object.values(ctx.specData.variableServiceAssociations ?? {})) {
    const variable = variables[association.variableId];
    if (!variable || variable.kind === 'secret' || variable.kind === 'file') continue;
    const env = byService.get(association.serviceId) ?? {};
    env[keyOf(variable.name)] = association.overrideValue ?? variable.value;
    byService.set(association.serviceId, env);
  }

  for (const [serviceId, env] of byService) {
    byService.set(serviceId, Object.fromEntries(Object.entries(env).sort(([a], [b]) => a.localeCompare(b))));
  }
  return byService;
}

/** The name of an actor of the spec, for an edge or a tool edge. */
const actorName = (spec: ProjectSpecification, actorId: string | undefined, fallback: string): string =>
  (actorId ? spec.actors?.[actorId]?.name : undefined) ?? fallback;

function edgesOf(ctx: PluginContext): Edge[] {
  const spec = ctx.specData;
  const services = spec.services ?? {};
  const endpoints = spec.endpoints ?? {};

  const edges: Edge[] = [];
  for (const call of effectiveAccess(spec).calls) {
    // A role or "any valid token" is a claim inside a token, not a caller on the network: no edge, no exposure.
    if (call.actorType === 'ROLE' || call.actorType === 'AUTHENTICATED') continue;
    const endpoint = endpoints[call.endpointId];
    const callee = endpoint ? services[endpoint.serviceId] : undefined;
    const isPublic = call.actorType === 'PUBLIC';
    edges.push({
      from: isPublic ? actorName(spec, call.actorId, 'World') : (services[call.actorRef]?.name ?? call.actorRef),
      to: callee?.name ?? endpoint?.serviceId ?? '<unknown>',
      path: endpoint?.path ?? '*',
      kind: 'token',
      ...(isPublic ? { external: true } : {}),
    });
  }
  return dedupe(edges);
}

/** The services, by id, that send one event (a connection from their endpoint or function into it) and that receive it. */
export type EventSides = { senders: Set<string>; receivers: Set<string> };

/** Per event id: who sends it and who receives it, as the connections say. An event of no connection is absent. */
export function eventSidesOf(spec: Pick<ProjectSpecification, 'connections' | 'endpoints' | 'functions'>): Map<string, EventSides> {
  const sides = new Map<string, EventSides>();
  const sideOf = (eventId: string): EventSides => {
    if (!sides.has(eventId)) sides.set(eventId, { senders: new Set(), receivers: new Set() });
    return sides.get(eventId)!;
  };
  for (const { from, to } of Object.values(spec.connections ?? {})) {
    if (to.type === 'event') {
      const sender = ownerServiceOf(from, spec);
      if (sender) sideOf(to.id).senders.add(sender);
    } else if (from.type === 'event') {
      const receiver = ownerServiceOf(to, spec);
      if (receiver) sideOf(from.id).receivers.add(receiver);
    }
  }
  return sides;
}

/**
 * Service-to-service links over events: an endpoint or function sends an event, the event reaches another service's
 * endpoint or function. They count as a way for reachability only and never become a token edge, so no network rule or
 * allowlist entry follows from them.
 */
export function eventLinksOf(spec: ProjectSpecification): Pick<Edge, 'from' | 'to'>[] {
  const nameOf = (serviceId: string): string | undefined => spec.services?.[serviceId]?.name;
  const links: Pick<Edge, 'from' | 'to'>[] = [];
  for (const { senders, receivers } of eventSidesOf(spec).values()) {
    for (const sender of senders) {
      for (const receiver of receivers) {
        const from = nameOf(sender);
        const to = nameOf(receiver);
        if (from && to) links.push({ from, to });
      }
    }
  }
  return links;
}

/** What the connections say about external tools: who reaches a tool and what a tool calls. */
export function toolEdgesOf(spec: ProjectSpecification): ToolEdge[] {
  const { toolTargets, toolCalls } = effectiveAccess(spec);
  const toolName = (id: string): string => spec.externalTools?.[id]?.name ?? id;
  const edges: ToolEdge[] = [];
  for (const target of toolTargets) {
    const kind = target.actorType === 'SERVICE' ? 'service' : target.actorType === 'TOOL' ? 'tool' : 'actor';
    const from =
      target.actorType === 'SERVICE'
        ? (spec.services?.[target.actorRef]?.name ?? target.actorRef)
        : target.actorType === 'TOOL'
          ? toolName(target.actorRef)
          : actorName(spec, target.actorId, target.actorRef);
    edges.push({ from, fromKind: kind, to: toolName(target.toolId), toKind: 'tool', ...(target.endpointKey ? { endpointKey: target.endpointKey } : {}), path: '*' });
  }
  for (const call of toolCalls) {
    const service = call.endpointId ? spec.endpoints?.[call.endpointId]?.serviceId : spec.functions?.[call.functionId ?? '']?.serviceId;
    const callee = service ? spec.services?.[service]?.name : undefined;
    if (!callee) continue;
    edges.push({ from: toolName(call.toolId), fromKind: 'tool', to: callee, toKind: 'service', path: call.endpointId ? (spec.endpoints?.[call.endpointId]?.path ?? '*') : '*' });
  }
  return edges.sort((left, right) => `${left.from}->${left.to}:${left.endpointKey ?? ''}`.localeCompare(`${right.from}->${right.to}:${right.endpointKey ?? ''}`));
}

const edgeKey = (edge: Edge): string => `${edge.from}->${edge.to}:${edge.path}`;

export function dedupe(edges: Edge[]): Edge[] {
  const byKey = new Map<string, Edge>();
  for (const edge of edges) byKey.set(edgeKey(edge), edge);
  return [...byKey.values()].sort((left, right) => edgeKey(left).localeCompare(edgeKey(right)));
}

/**
 * Transitive closure from the exposed services — the part a schema could never express. A service
 * no path reaches is a warning, not an error: it may be a scheduled worker. Saying nothing would
 * be the bug (a rule nobody can trigger reads as protection).
 */
export function unreachableFrom(names: string[], exposed: Set<string>, edges: Pick<Edge, 'from' | 'to'>[]): string[] {
  const reachable = new Set(exposed);

  for (let changed = true; changed; ) {
    changed = false;
    for (const edge of edges) {
      if (reachable.has(edge.from) && !reachable.has(edge.to)) {
        reachable.add(edge.to);
        changed = true;
      }
    }
  }

  return names.filter((name) => !reachable.has(name)).sort();
}

export function validate(names: Set<string>, edges: Edge[], unreachable: string[]): Finding[] {
  const findings: Finding[] = [];

  for (const edge of edges) {
    if (!names.has(edge.to)) {
      findings.push({
        severity: 'error',
        code: 'ERR_EDGE_TARGET_UNKNOWN',
        message: `${edge.from} -> ${edge.to}: no such service`,
      });
    }
    if (!edge.external && !names.has(edge.from)) {
      findings.push({
        severity: 'error',
        code: 'ERR_EDGE_ACTOR_UNKNOWN',
        message: `${edge.from} -> ${edge.to}: caller is not a service`,
      });
    }
  }

  for (const name of unreachable) {
    findings.push({
      severity: 'warning',
      code: 'WARN_SERVICE_UNREACHABLE',
      message: `${name}: no path from an exposed service — dead rule?`,
    });
  }

  return findings.sort((left, right) => left.message.localeCompare(right.message));
}

/** Services whose functions a cron job starts: the clock is a way in, like an exposed service. */
export function cronStartedServices(spec: ProjectSpecification): Set<string> {
  return new Set(cronJobLayout(spec).flatMap((cronJob) => cronJob.functions.map((fn) => fn.serviceId)));
}

/** Services a caller from outside the service reaches through a function: an actor, a tool, or another service. */
function functionCallees(spec: ProjectSpecification, from: 'actors' | 'all'): Set<string> {
  const { functionCalls, toolCalls } = effectiveAccess(spec);
  const callees = new Set<string>();
  for (const call of functionCalls) {
    const callee = spec.functions?.[call.functionId]?.serviceId;
    if (!callee) continue;
    const byActor = call.actorType === 'PUBLIC' || call.actorType === 'ROLE' || call.actorType === 'AUTHENTICATED';
    if (byActor || (from === 'all' && call.actorRef !== callee)) callees.add(callee);
  }
  for (const call of toolCalls) {
    const callee = call.functionId ? spec.functions?.[call.functionId]?.serviceId : undefined;
    if (callee) callees.add(callee);
  }
  return callees;
}

/** Services only cron jobs start: no endpoint, no event that arrives at them, no function another caller calls. */
function cronOnlyServices(spec: ProjectSpecification): Set<string> {
  const started = cronStartedServices(spec);
  const busy = new Set([...Object.values(spec.endpoints ?? {}).map((endpoint) => endpoint.serviceId), ...functionCallees(spec, 'all')]);
  for (const { from, to } of Object.values(spec.connections ?? {})) {
    // An event that arrives at one of its endpoints or functions: the service has to listen.
    const receiver = from.type === 'event' ? ownerServiceOf(to, spec) : undefined;
    if (receiver) busy.add(receiver);
  }
  return new Set([...started].filter((serviceId) => !busy.has(serviceId)));
}

/** Services a caller from outside can enter: those with endpoints and those whose functions an actor or a tool calls. */
export function enterableServices(spec: ProjectSpecification): Set<string> {
  return new Set([...Object.values(spec.endpoints ?? {}).map((endpoint) => endpoint.serviceId), ...functionCallees(spec, 'actors')]);
}

export function buildGraph(ctx: PluginContext): Graph {
  const services = Object.values(ctx.specData.services ?? {})
    .filter((service): service is typeof service & { id: string } => Boolean(service.id))
    .sort((left, right) => left.name.localeCompare(right.name));

  const basePort = numberOption(ctx, 'basePort', DEFAULT_BASE_PORT);
  const replicas = numberOption(ctx, 'replicas', DEFAULT_REPLICAS);
  const layout = collectDatabaseLayout(ctx) ?? [];
  const buckets = ctx.plugins.has(BUCKETS_PLUGIN) ? bucketLayout(ctx.specData) : [];
  const secrets = secretsOf(ctx);
  const secretFiles = secretFilesOf(ctx);
  const env = envOf(ctx);
  const edges = edgesOf(ctx);

  // External (named-actor) callers don't disqualify their target from being `exposed` — being
  // reachable from outside the mesh is exactly what makes it an entry point.
  const called = new Set(edges.filter((edge) => !edge.external).map((edge) => edge.to));
  // A service with endpoints, or one whose function an actor calls, is a way in from outside.
  const canBeEntered = enterableServices(ctx.specData);

  const cronOnly = cronOnlyServices(ctx.specData);
  const workloads: Workload[] = services.map((service, index) => ({
    serviceId: service.id,
    name: service.name,
    // Ports come from the base plus the position in the NAME-sorted list, so the same spec always
    // yields the same numbers. A port addresses no state, so a shift on rename is harmless — the
    // names that DO address state (namespace, KV path, SPIFFE DNS name) come from the slug.
    port: basePort + index,
    replicas,
    database: usesOf(layout, service.id).length > 0,
    databases: usesOf(layout, service.id),
    buckets: usesOf(buckets, service.id),
    exposed: canBeEntered.has(service.id) && !called.has(service.name),
    cronOnly: cronOnly.has(service.id) && !called.has(service.name),
    secrets: secrets.get(service.id) ?? [],
    secretFiles: (secretFiles.get(service.id) ?? []).map((file) => ({ ...file, path: `${secretFilesDir(service.name)}/${file.fileName}` })),
    env: env.get(service.id) ?? {},
  }));

  const names = new Set(workloads.map((workload) => workload.name));
  const exposed = new Set(workloads.filter((workload) => workload.exposed).map((w) => w.name));
  const toolEdges = toolEdgesOf(ctx.specData);
  // A tool an actor reaches is a way in; what it calls is reachable. Tools are nodes of this pass only, as "tool:<name>".
  const tools = Object.values(ctx.specData.externalTools ?? {})
    .filter((tool): tool is typeof tool & { id: string } => tool.id !== undefined)
    .map((tool) => ({
      id: tool.id,
      name: tool.name,
      ...(tool.description ? { description: tool.description } : {}),
      installedBy: (ctx.specData.plugins ?? []).filter((entry) => pickElementIds(entry, 'externalTool').includes(tool.id)).map((entry) => entry.id).sort(),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
  const toolNode = (name: string, kind: string): string => (kind === 'tool' ? `tool:${name}` : name);
  // The clock starts a service whose function a cron job runs, so it is an entry like an exposed one.
  const clocked = [...cronStartedServices(ctx.specData)].map((serviceId) => ctx.specData.services?.[serviceId]?.name).filter((name): name is string => name !== undefined);
  const roots = new Set([...exposed, ...clocked, ...toolEdges.filter((edge) => edge.fromKind === 'actor').map((edge) => `tool:${edge.to}`)]);
  const toolLinks = toolEdges.map((edge) => ({ from: toolNode(edge.from, edge.fromKind), to: toolNode(edge.to, edge.toKind) }));
  const unreachable = unreachableFrom([...names].sort(), roots, [...edges, ...eventLinksOf(ctx.specData), ...toolLinks]);

  return {
    namespace: ctx.specData.slug,
    project: ctx.specData.name,
    slug: ctx.specData.slug,
    workloads,
    databases: layout,
    buckets,
    edges,
    tools,
    toolEdges,
    unreachable,
    findings: validate(names, edges, unreachable),
  };
}

/** Who may call this workload, from the reversed edges. */
export const callersOf = (graph: Graph, name: string): string[] =>
  [...new Set(graph.edges.filter((edge) => edge.to === name).map((edge) => edge.from))].sort();

/** Where this workload is allowed to go, from its own edges. */
export const targetsOf = (graph: Graph, name: string): string[] =>
  [...new Set(graph.edges.filter((edge) => edge.from === name).map((edge) => edge.to))].sort();

export const portOf = (graph: Graph, name: string): number =>
  graph.workloads.find((workload) => workload.name === name)?.port ?? 0;
