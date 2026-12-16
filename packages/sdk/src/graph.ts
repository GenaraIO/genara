import { cronJobLayout, effectiveAccess, type ProjectSpecification, type WholeCallAccess } from '@genara-io/sdk-spec';

import type { PluginContext } from './context.js';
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
 * WARUM DAS HIER IM SDK LIEGT UND NICHT MEHR IN io.genara.helm-chart (verlegt 2026-08-26):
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
 * WHAT THE SPEC ACTUALLY CARRIES, and what it does not. ProjectSpecification v7 has `services`
 * (name + technology), `endpoints`, `accessControlAllowList`, `variables` +
 * `variableServiceAssociations`, and a project `slug`. It has NO port, NO replica count, NO
 * `calls`, NO `exposedAt`, NO `database` flag. Rather than quietly adding fields to the spec
 * (`.claude/CLAUDE.md` §4: a k3s term leaking into the spec is a defect — `needsAuthentikHostAlias`
 * is the recorded example), each of those is answered from something that already exists:
 *
 *   • edges      — accessControlAllowList. One entry per (endpoint, calling service). This is the
 *                  spec's `allowedActors`, and it sits at the CALLEE while producing rules at both
 *                  ends. That inversion is why this is computed, not templated.
 *   • database   — measured, not declared: io.genara.prisma's write report says which services got
 *                  a schema. A capability is what a plugin DID, not what someone ticked.
 *   • exposed    — graph roots: a service with endpoints, or one an actor reaches as a whole (a `service`
 *                  element), that no other service is allowed to call is an entry point. Derived, and it is also the seed the reachability pass needs.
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
   * True when `from` is a named actor (e.g. "World", a workflow actor's name) rather than a
   * workload — the spec's actorType: 'NAMED_ACTOR' case. Such a caller is never in `names`, is
   * excluded from `called` (an external caller doesn't disqualify its target from being
   * `exposed`), and is exempt from validate()'s ERR_EDGE_ACTOR_UNKNOWN check.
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
  /** capability:database — a workflow connects it to a laid-out database, or io.genara.prisma left a schema. */
  database: boolean;
  /** The databases the workflows connect it to, with the effective level; empty unless a plugin lays them out (contributes.databaseLayout, or io.genara.databases). */
  databases: ResourceUse[];
  /** The buckets the workflows connect it to; empty without io.genara.buckets. */
  buckets: ResourceUse[];
  /** A graph root: nothing in the spec is allowed to call it, so it is the way in. */
  exposed: boolean;
  /** Only cron jobs start its processes: no endpoint, no event it receives, no caller as a whole, so nothing needs a running pod. */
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

/** An arrow into or out of a tool, by name. A tool is never an edge of `edges`, so no network rule follows from it. */
export type ToolEdge = {
  from: string;
  fromKind: 'service' | 'actor' | 'tool';
  to: string;
  toKind: 'service' | 'tool';
  /** The manifest endpoint an arrow into a tool names; absent for the tool as a whole. */
  endpointKey?: string;
  /** The path an arrow out of a tool calls; '*' for a whole service. */
  path: string;
};

export type Finding = { severity: 'error' | 'warning'; code: string; message: string };

export type Graph = {
  /** Business namespace. The project slug is the spec's own stable key — nothing invented. */
  namespace: string;
  project: string;
  slug: string;
  workloads: Workload[];
  /** Physical databases laid out by contributes.databaseLayout plugins, or all with io.genara.databases; empty without either. */
  databases: PhysicalResource[];
  buckets: PhysicalResource[];
  edges: Edge[];
  /** The external tools of the spec with the plugins installed on them; empty when the spec has none. */
  tools: GraphTool[];
  /** The arrows into and out of tools, kept apart from `edges`. */
  toolEdges: ToolEdge[];
  unreachable: string[];
  findings: Finding[];
};


const PRISMA = 'genara/prisma';
const DEFAULT_BASE_PORT = 3000;
const DEFAULT_REPLICAS = 1;

/**
 * The one function that turns a declared name into a key. KV property, env var and the chart's
 * `workloads[].secrets` entry are all THIS string — that is the triple name match from
 * plugins/META-TEMPLATE.md §3, and it holds by construction because there is one function, not
 * three conventions. io.genara.openbao-secrets imports it for the HCL side.
 */
export const keyOf = (variableName: string): string => HELPERS.constant(variableName);

const numberOption = (ctx: PluginContext, key: string, fallback: number): number => {
  const value = ctx.config.options[key];
  return typeof value === 'number' ? value : fallback;
};

/** Which services io.genara.prisma actually wrote a schema for. */
function databasesOf(ctx: PluginContext): Set<string> {
  const report = ctx.plugins.get(PRISMA)?.report;
  if (!report) return new Set();

  const names = new Set<string>();
  for (const path of [...report.created, ...report.modified]) {
    const match = /^services\/([^/]+)\/prisma\/schema\.prisma$/.exec(path);
    if (match?.[1]) names.add(match[1]);
  }
  return names;
}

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

// A spec without workflows (a hand-built one) has no arrows to a whole service.
export const wholeCallsOf = (spec: ProjectSpecification): WholeCallAccess[] =>
  spec.workflows ? effectiveAccess(spec).wholeCalls : [];

function edgesOf(ctx: PluginContext): Edge[] {
  const services = ctx.specData.services ?? {};
  const endpoints = ctx.specData.endpoints ?? {};

  const edges: Edge[] = [];
  for (const entry of Object.values(ctx.specData.accessControlAllowList ?? {})) {
    // A role or "any valid token" is a claim inside a token, not a caller on the network: no edge, no exposure.
    if (!entry.allowed || entry.actorType === 'ROLE' || entry.actorType === 'AUTHENTICATED') continue;
    const endpoint = endpoints[entry.endpointId];
    const callee = endpoint ? services[endpoint.serviceId] : undefined;
    const isNamedActor = entry.actorType === 'NAMED_ACTOR';
    const caller = isNamedActor ? undefined : services[entry.actorRef];
    edges.push({
      from: caller?.name ?? entry.actorRef,
      to: callee?.name ?? endpoint?.serviceId ?? '<unknown>',
      path: endpoint?.path ?? '*',
      kind: 'token',
      ...(isNamedActor ? { external: true } : {}),
    });
  }

  // An arrow into a whole service allows every path of it: the same token edge, with the path left open.
  for (const whole of wholeCallsOf(ctx.specData)) {
    const callee = services[whole.serviceId];
    if (!callee) continue;
    const isNamedActor = whole.actorType === 'NAMED_ACTOR';
    edges.push({
      from: isNamedActor ? whole.actorRef : (services[whole.actorRef]?.name ?? whole.actorRef),
      to: callee.name,
      path: '*',
      kind: 'token',
      ...(isNamedActor ? { external: true } : {}),
    });
  }

  return dedupe(edges);
}

type WorkflowElement = { type: string } & Record<string, unknown>;

function serviceOfElement(element: WorkflowElement | undefined, spec: ProjectSpecification): string | undefined {
  if (element?.type === 'endpoint') return spec.endpoints?.[element.endpointId as string]?.serviceId;
  if (element?.type === 'process') return spec.processes?.[element.processId as string]?.serviceId;
  return undefined;
}

/**
 * Service-to-service links over events: a service's step draws an arrow into an event, the event into
 * another service's step. They count as a way for reachability only and never become a token edge,
 * so no network rule or allowlist entry follows from them.
 */
export function eventLinksOf(spec: ProjectSpecification): Pick<Edge, 'from' | 'to'>[] {
  const senders = new Map<string, Set<string>>();
  const receivers = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, eventId: string, serviceId: string | undefined) => {
    const name = serviceId ? spec.services?.[serviceId]?.name : undefined;
    if (name) map.set(eventId, (map.get(eventId) ?? new Set<string>()).add(name));
  };

  for (const workflow of Object.values(spec.workflows ?? {})) {
    const elements = workflow.elements as Record<string, WorkflowElement>;
    for (const connector of Object.values(workflow.connectors ?? {})) {
      const origin = elements[connector.originId];
      const target = elements[connector.destinationId];
      if (target?.type === 'event') add(senders, target.eventId as string, serviceOfElement(origin, spec));
      else if (origin?.type === 'event') add(receivers, origin.eventId as string, serviceOfElement(target, spec));
    }
  }

  const links: Pick<Edge, 'from' | 'to'>[] = [];
  for (const [eventId, from] of senders) {
    for (const sender of from) for (const receiver of receivers.get(eventId) ?? []) links.push({ from: sender, to: receiver });
  }
  return links;
}

/** What the arrows of the workflows say about external tools: who reaches a tool and what a tool calls. */
export function toolEdgesOf(spec: ProjectSpecification): ToolEdge[] {
  if (!spec.workflows) return [];
  const { toolTargets, toolCalls } = effectiveAccess(spec);
  const toolName = (id: string): string => spec.externalTools?.[id]?.name ?? id;
  const edges: ToolEdge[] = [];
  for (const target of toolTargets) {
    const kind = target.actorType === 'SERVICE' ? 'service' : target.actorType === 'TOOL' ? 'tool' : 'actor';
    const from = target.actorType === 'SERVICE' ? (spec.services?.[target.actorRef]?.name ?? target.actorRef) : target.actorType === 'TOOL' ? toolName(target.actorRef) : target.actorRef;
    edges.push({ from, fromKind: kind, to: toolName(target.toolId), toKind: 'tool', ...(target.endpointKey ? { endpointKey: target.endpointKey } : {}), path: '*' });
  }
  for (const call of toolCalls) {
    const service = call.serviceId ?? spec.endpoints?.[call.endpointId ?? '']?.serviceId;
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

/** Services whose processes only cron jobs start: they run in a CronJob pod, so they need no Deployment of their own. */
export function cronStartedServices(spec: ProjectSpecification): Set<string> {
  return new Set(cronJobLayout({ ...spec, workflows: spec.workflows ?? {}, endpoints: spec.endpoints ?? {}, processes: spec.processes ?? {} }).flatMap((cronJob) => cronJob.processes.map((process) => process.serviceId)));
}

function cronOnlyServices(spec: ProjectSpecification): Set<string> {
  const started = cronStartedServices(spec);
  const busy = new Set([
    ...Object.values(spec.endpoints ?? {}).map((endpoint) => endpoint.serviceId),
    ...wholeCallsOf(spec).map((whole) => whole.serviceId),
  ]);
  for (const workflow of Object.values(spec.workflows ?? {})) {
    const elements = workflow.elements as Record<string, WorkflowElement>;
    for (const connector of Object.values(workflow.connectors ?? {})) {
      const origin = elements[connector.originId];
      const target = elements[connector.destinationId];
      // An event that arrives at one of its processes: the service has to listen.
      const receiver = origin?.type === 'event' ? serviceOfElement(target, spec) : undefined;
      if (receiver) busy.add(receiver);
    }
  }
  return new Set([...started].filter((serviceId) => !busy.has(serviceId)));
}

export function buildGraph(ctx: PluginContext): Graph {
  const services = Object.values(ctx.specData.services ?? {})
    .filter((service): service is typeof service & { id: string } => Boolean(service.id))
    .sort((left, right) => left.name.localeCompare(right.name));

  const basePort = numberOption(ctx, 'basePort', DEFAULT_BASE_PORT);
  const replicas = numberOption(ctx, 'replicas', DEFAULT_REPLICAS);
  const declared = collectDatabaseLayout(ctx);
  const layout = declared ?? [];
  const buckets = ctx.plugins.has(BUCKETS_PLUGIN) ? bucketLayout(ctx.specData) : [];
  const legacy = declared ? new Set<string>() : databasesOf(ctx);
  const secrets = secretsOf(ctx);
  const secretFiles = secretFilesOf(ctx);
  const env = envOf(ctx);
  const edges = edgesOf(ctx);

  // External (named-actor) callers don't disqualify their target from being `exposed` — being
  // reachable from outside the mesh is exactly what makes it an entry point.
  const called = new Set(edges.filter((edge) => !edge.external).map((edge) => edge.to));
  // A service with endpoints, or one an actor reaches as a whole, is a way in from outside.
  const canBeEntered = new Set([
    ...Object.values(ctx.specData.endpoints ?? {}).map((endpoint) => endpoint.serviceId),
    ...wholeCallsOf(ctx.specData)
      .filter((whole) => whole.actorType === 'NAMED_ACTOR')
      .map((whole) => whole.serviceId),
  ]);

  const cronOnly = cronOnlyServices(ctx.specData);
  const workloads: Workload[] = services.map((service, index) => ({
    serviceId: service.id,
    name: service.name,
    // Ports come from the base plus the position in the NAME-sorted list, so the same spec always
    // yields the same numbers. A port addresses no state, so a shift on rename is harmless — the
    // names that DO address state (namespace, KV path, SPIFFE DNS name) come from the slug.
    port: basePort + index,
    replicas,
    database: legacy.has(service.name) || usesOf(layout, service.id).length > 0,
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
      installedBy: (ctx.specData.plugins ?? []).filter((entry) => entry.enabled && (entry.toolIds ?? []).includes(tool.id)).map((entry) => entry.id).sort(),
    }))
    .sort((left, right) => left.name.localeCompare(right.name));
  const toolNode = (name: string, kind: string): string => (kind === 'tool' ? `tool:${name}` : name);
  // The clock starts a service whose process a cron job runs, so it is an entry like an exposed one.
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
