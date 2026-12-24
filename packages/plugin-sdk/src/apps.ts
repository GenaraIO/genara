import type { AccessLevel, DatabaseKind } from '@genara-io/model';
import type { DatabaseGroup, PluginConfig, PluginContext, ServiceGroup } from './context.js';
import { mergeConfig } from './manifest-config.js';
import { HELPERS } from './render/placeholders.js';
import { databaseLayout, type PhysicalResource, type ResourceUse } from './databases.js';
import {
  buildGraph,
  cronStartedServices,
  dedupe,
  enterableServices,
  eventLinksOf,
  secretFilesDir,
  unreachableFrom,
  validate,
  type Edge,
  type Finding,
  type Graph,
  type ToolEdge,
  type Workload,
} from './graph.js';

/** One app of the deployment: a workload of the spec, or a service in none on its own. Every app lives in services/<name>. */
export type AppUnit = { name: string; dir: string; serviceIds: string[]; grouped: boolean };

const byName = (left: { name: string }, right: { name: string }): number => left.name.localeCompare(right.name);
const byText = (left: string, right: string): number => left.localeCompare(right);

type SpecReference = { id: string; configuration?: unknown; serviceIds?: string[]; serviceConfiguration?: Record<string, { options?: Record<string, unknown> }> };

/** The entry of a plugin in the spec, found by its path or by its registry pin. */
export function referenceOf(ctx: Pick<PluginContext, 'specData' | 'plugins'>, pluginId: string): SpecReference | undefined {
  const artifactId = ctx.plugins.get(pluginId)?.artifactId;
  return ((ctx.specData.plugins ?? []) as SpecReference[]).find((entry) => entry.id === pluginId || entry.id === artifactId);
}

/** An app is in the scope of a plugin when the scope is empty or holds one of its services. */
export const inScope = (unit: AppUnit, scope: string[] | undefined): boolean => !scope?.length || unit.serviceIds.some((id) => scope.includes(id));

/** The path inside an app. */
export const inUnit = (unit: Pick<AppUnit, 'dir'>, path: string): string => `${unit.dir}/${path}`;

/** The options of a plugin for one app: the project's, with the override of its service for an app on its own. A workload of several takes the project's. */
export function optionsFor(ctx: Pick<PluginContext, 'config'>, own: SpecReference | undefined, unit: AppUnit): PluginConfig['options'] {
  const override = !unit.grouped ? own?.serviceConfiguration?.[unit.serviceIds[0]!]?.options : undefined;
  return { ...ctx.config.options, ...override } as PluginConfig['options'];
}

/**
 * The apps of a project: the workloads of the spec, every other service on its own. With genara/nestjs scoped to some
 * services, a workload holds only those; services of another framework stay apps of their own.
 */
export function buildAppUnits(ctx: PluginContext): AppUnit[] {
  // A service is keyed by its id in the spec; a hand-built spec may leave the field out.
  const services: { id: string; name: string }[] = [];
  for (const [key, service] of Object.entries(ctx.specData.services ?? {})) services.push({ id: service.id ?? key, name: service.name });
  services.sort(byName);
  const scope = referenceOf(ctx, 'genara/nestjs')?.serviceIds;
  const served = new Set(services.filter((service) => !scope?.length || scope.includes(service.id)).map((service) => service.id));
  const grouped = new Set<string>();
  const units: AppUnit[] = [];
  for (const workload of Object.values(ctx.specData.workloads ?? {})) {
    const members = workload.serviceIds.filter((id) => served.has(id) && !grouped.has(id));
    if (members.length === 0) continue;
    for (const id of members) grouped.add(id);
    units.push({ name: workload.name, dir: `services/${workload.name}`, serviceIds: members, grouped: true });
  }
  for (const service of services) if (!grouped.has(service.id)) units.push({ name: service.name, dir: `services/${service.name}`, serviceIds: [service.id], grouped: false });
  return units.sort(byName);
}

/** One file of a database plugin that stores several databases together: its name, the ids of the databases in it and their names. */
export type DatabaseFile = { name: string; databaseIds: string[]; members: string[]; services: PhysicalResource['services'] };

/**
 * The files a plugin with a `groups` option over databases (genara/sqlite, genara/postgresql, genara/mongodb) puts the databases of
 * one kind in, relational unless named: each group over the databases that exist, then every other database alone under its own name.
 * An id the spec no longer has leaves its group, a group left empty is dropped. `services` are the services whose connections reach any
 * database of the file, at the highest level.
 */
export function buildDatabaseFiles(ctx: Pick<PluginContext, 'specData' | 'plugins'>, pluginId: string, kind: DatabaseKind = 'relational'): DatabaseFile[] {
  const info = ctx.plugins.get(pluginId);
  const reference = ((ctx.specData.plugins ?? []) as SpecReference[]).find((entry) => entry.id === pluginId || entry.id === info?.artifactId);
  const configured = (info ? (mergeConfig(info.manifest, reference?.configuration as never).options.groups ?? []) : []) as (ServiceGroup | DatabaseGroup)[];
  const databases = databaseLayout(ctx.specData, pluginId).filter((database) => (database.kind ?? (database.engine === 'mongodb' ? 'collection' : 'relational')) === kind);
  const byId = new Map(databases.map((database) => [database.id, database]));
  const used = new Set<string>();
  const files: DatabaseFile[] = [];
  const add = (name: string, ids: string[]) => {
    const present = ids.map((id) => byId.get(id)).filter((database): database is PhysicalResource => database !== undefined);
    const services = new Map<string, PhysicalResource['services'][number]>();
    for (const database of present) {
      used.add(database.id);
      for (const member of database.services) {
        const known = services.get(member.serviceId);
        if (!known || rank(member.level) > rank(known.level)) services.set(member.serviceId, member);
      }
    }
    if (present.length > 0)
      files.push({ name, databaseIds: present.map((database) => database.id), members: present.map((database) => database.name).sort(byText), services: [...services.values()].sort(byName) });
  };
  for (const group of configured) {
    if (!('databaseIds' in group)) continue;
    add(group.name, group.databaseIds.filter((id) => !used.has(id)));
  }
  for (const database of databases) if (!used.has(database.id)) add(database.name, [database.id]);
  const names = new Set<string>();
  for (const file of files) {
    if (names.has(file.name)) throw new Error(`Two database files would be named "${file.name}": a group has the name of a database that is in no group. Rename the group.`);
    names.add(file.name);
  }
  return files.sort(byName);
}

type GroupedGraph = { databases: PhysicalResource[]; workloads: { name: string; serviceId?: string; serviceIds?: string[]; databases: ResourceUse[] }[]; warnings?: string[] };

/** The app of each service: a workload of the app graph lists its services, one of buildGraph is its service. */
const buildAppByService = (workloads: GroupedGraph['workloads']): Map<string, string> => {
  const apps = new Map<string, string>();
  for (const workload of workloads) for (const id of workload.serviceIds ?? (workload.serviceId ? [workload.serviceId] : [])) apps.set(id, workload.name);
  return apps;
};

/**
 * The members of a database or bucket named by their app, as the role and the certificate are: two services of one app become one
 * member at the highest level. The raise is already named by mergeUses or mergeDatabaseFiles from the workload's side.
 */
function mergeMembersByApp(members: PhysicalResource['services'], apps: Map<string, string>): PhysicalResource['services'] {
  const merged = new Map<string, PhysicalResource['services'][number]>();
  for (const member of members) {
    const name = apps.get(member.serviceId) ?? member.name;
    const known = merged.get(name);
    if (!known || rank(member.level) > rank(known.level)) merged.set(name, { ...member, serviceId: known?.serviceId ?? member.serviceId, name });
  }
  return [...merged.values()].sort(byName);
}

/**
 * The graph with each file of a database plugin as one database named after the file: a group of spec databases is one database
 * of the deployment. A workload's uses of the members become one use of the file at the highest level. Other databases stay.
 * Each raise this brings (a higher level, or the tables of a member its connections do not reach) is named in `warnings`, if the graph has them.
 */
export function mergeDatabaseFiles<G extends GroupedGraph>(graph: G, files: DatabaseFile[]): G {
  const fileById = new Map<string, DatabaseFile>();
  for (const file of files) for (const id of file.databaseIds) fileById.set(id, file);
  const apps = buildAppByService(graph.workloads);
  const renamed = new Map<string, string>();
  const databases: PhysicalResource[] = [];
  for (const database of graph.databases) {
    const file = fileById.get(database.id);
    if (!file) {
      databases.push(database);
      continue;
    }
    renamed.set(database.name, file.name);
    if (databases.some((each) => each.name === file.name)) continue;
    databases.push({ ...database, id: file.databaseIds[0]!, name: file.name, services: mergeMembersByApp(file.services, apps) });
  }
  const fileByName = new Map(files.map((file) => [file.name, file]));
  const warnings: string[] = [];
  const workloads = graph.workloads.map((workload) => {
    const uses = new Map<string, ResourceUse>();
    for (const use of workload.databases) {
      const name = renamed.get(use.name) ?? use.name;
      const known = uses.get(name);
      if (!known || rank(use.level) > rank(known.level)) uses.set(name, { ...use, name });
    }
    for (const [name, merged] of uses) {
      const file = fileByName.get(name);
      if (!file) continue;
      const own = new Map(workload.databases.filter((use) => renamed.get(use.name) === name).map((use) => [use.name, use.level]));
      for (const member of file.members) {
        const level = own.get(member);
        if (level === undefined) warnings.push(`${workload.name}: database group ${name} gives it ${merged.level} on ${member} too, which its connections do not reach`);
        else if (rank(level) < rank(merged.level)) warnings.push(`${workload.name}: database ${member} is ${merged.level} through the group ${name}, ${level} alone`);
      }
    }
    return { ...workload, databases: [...uses.values()].sort(byName) };
  });
  return { ...graph, databases: databases.sort(byName), workloads, ...(graph.warnings ? { warnings: [...graph.warnings, ...warnings] } : {}) } as G;
}

/** The pipeline file of an app: next to the app, or for the root app (whose folder holds the project pipeline itself) under ci/. */
export const ciFileOf = (unit: Pick<AppUnit, 'dir'>): string => `${unit.dir}/.gitlab-ci.yml`;

/** A workload of the app graph: the merge of the workloads of its services. `serviceId` is the first member. */
export type AppWorkload = Workload & { serviceIds: string[]; grouped: boolean; dir: string };

export type AppGraph = Omit<Graph, 'workloads'> & {
  workloads: AppWorkload[];
  /** What the merge did that a person should see: a level raised, a value that differs. Plugins log these. */
  warnings: string[];
};

const LEVELS: AccessLevel[] = ['read', 'readwrite'];
const rank = (level: AccessLevel): number => LEVELS.indexOf(level);

/** The highest level wins; each raise is named in `warnings`. */
export function mergeUses(app: string, members: { name: string; uses: ResourceUse[] }[], kind: string, warnings: string[]): ResourceUse[] {
  const merged = new Map<string, ResourceUse>();
  for (const member of members) {
    for (const use of member.uses) {
      const known = merged.get(use.name);
      if (!known) {
        merged.set(use.name, { ...use });
        continue;
      }
      if (rank(use.level) > rank(known.level)) {
        warnings.push(`${app}: ${kind} ${use.name} is ${use.level} for the whole app because ${member.name} needs it, ${known.level} before`);
        merged.set(use.name, { ...known, level: use.level });
      } else if (rank(use.level) < rank(known.level)) {
        warnings.push(`${app}: ${kind} ${use.name} is ${known.level} for the whole app, ${member.name} alone would have ${use.level}`);
      }
    }
  }
  return [...merged.values()].sort(byName);
}

/** The connections into and out of tools, with the services named by their app; two that become one are listed once. */
export function mapToolEdges(edges: ToolEdge[], appNames: Map<string, string>): ToolEdge[] {
  const mapped: ToolEdge[] = [];
  const seen = new Set<string>();
  for (const edge of edges) {
    const next = { ...edge, from: edge.fromKind === 'service' ? (appNames.get(edge.from) ?? edge.from) : edge.from, to: edge.toKind === 'service' ? (appNames.get(edge.to) ?? edge.to) : edge.to };
    const key = JSON.stringify(next);
    if (seen.has(key)) continue;
    seen.add(key);
    mapped.push(next);
  }
  return mapped;
}

/** One app as a workload: the union of what its member services need. */
function mergeApp(unit: AppUnit, index: number, basePort: number, members: Workload[], called: Set<string>, canBeEntered: Set<string>, warnings: string[], conflicts: Finding[]): AppWorkload {
  const names: string[] = [];
  for (const member of members) names.push(member.name);
  const env: Record<string, string> = {};
  const secrets = new Set<string>();
  const secretFiles = new Map<string, { key: string; fileName: string; path: string }>();
  const databaseUses: { name: string; uses: ResourceUse[] }[] = [];
  const bucketUses: { name: string; uses: ResourceUse[] }[] = [];
  let database = false;
  let cronOnly = true;
  for (const member of members) {
    for (const [key, value] of Object.entries(member.env)) {
      // The services of an app share one environment: two values for one variable cannot both hold, so the render refuses.
      if (key in env && env[key] !== value) conflicts.push({ severity: 'error', code: 'ERR_APP_ENV_CONFLICT', message: `${unit.name}: variable ${key} has different values for ${names.join(' and ')}, and an app has one environment` });
      else env[key] = value;
    }
    for (const key of member.secrets) secrets.add(key);
    for (const file of member.secretFiles) if (!secretFiles.has(file.key)) secretFiles.set(file.key, { ...file, path: `${secretFilesDir(unit.name)}/${file.fileName}` });
    databaseUses.push({ name: member.name, uses: member.databases });
    bucketUses.push({ name: member.name, uses: member.buckets });
    if (member.database) database = true;
    if (!member.cronOnly) cronOnly = false;
  }
  const sortedEnv: Record<string, string> = {};
  for (const key of Object.keys(env).sort(byText)) sortedEnv[key] = env[key]!;
  let entered = false;
  for (const id of unit.serviceIds) if (canBeEntered.has(id)) entered = true;
  return {
    ...members[0]!,
    name: unit.name,
    port: basePort + index,
    database,
    databases: mergeUses(unit.name, databaseUses, 'database', warnings),
    buckets: mergeUses(unit.name, bucketUses, 'bucket', warnings),
    exposed: entered && !called.has(unit.name),
    cronOnly: cronOnly && !called.has(unit.name),
    secrets: [...secrets].sort(byText),
    secretFiles: [...secretFiles.values()].sort((left, right) => byText(left.key, right.key)),
    env: sortedEnv,
    serviceIds: unit.serviceIds,
    grouped: unit.grouped,
    dir: unit.dir,
  };
}

/**
 * What reachability walks over: the edges between apps, the tool connections (a tool an actor reaches is a root) and the
 * events between services, named by their app. An event inside one app is one workload and links nothing.
 */
export function collectLinks(edges: Edge[], toolEdges: ToolEdge[], eventLinks: { from: string; to: string }[], appNames: Map<string, string>, roots: Set<string>): { from: string; to: string }[] {
  const links: { from: string; to: string }[] = [...edges];
  for (const edge of toolEdges) {
    if (edge.fromKind === 'actor') roots.add(`tool:${edge.to}`);
    links.push({ from: edge.fromKind === 'tool' ? `tool:${edge.from}` : edge.from, to: edge.toKind === 'tool' ? `tool:${edge.to}` : edge.to });
  }
  for (const link of eventLinks) {
    const from = appNames.get(link.from) ?? link.from;
    const to = appNames.get(link.to) ?? link.to;
    if (from !== to) links.push({ from, to });
  }
  return links;
}

/**
 * The deployment graph with apps as workloads. A group is one workload: one identity, one port, the union of what its
 * services need (the highest database and bucket level, all secrets and variables). Calls between members vanish
 * (it is one process), calls over the border stay. Without workloads it holds the same workloads as buildGraph.
 */
export function buildAppGraph(ctx: PluginContext): AppGraph {
  const graph = buildGraph(ctx);
  const units = buildAppUnits(ctx);
  const services = ctx.specData.services ?? {};
  const workloadById = new Map<string, Workload>();
  let basePort = Number.POSITIVE_INFINITY;
  for (const workload of graph.workloads) {
    workloadById.set(workload.serviceId, workload);
    if (workload.port < basePort) basePort = workload.port;
  }
  const appOf = new Map<string, AppUnit>();
  for (const unit of units) for (const id of unit.serviceIds) appOf.set(services[id]?.name ?? id, unit);
  const warnings: string[] = [];
  const conflicts: Finding[] = [];

  // The edges between apps: a call inside a workload stays in its process, a route of a grouped callee sits under the folder of its service.
  const mapped: Edge[] = [];
  const called = new Set<string>();
  for (const edge of graph.edges) {
    const from = edge.external ? edge.from : (appOf.get(edge.from)?.name ?? edge.from);
    const toUnit = appOf.get(edge.to);
    const to = toUnit?.name ?? edge.to;
    if (from === to) continue;
    const path = toUnit?.grouped && edge.path !== '*' ? `/${HELPERS.kebab(edge.to)}${edge.path}` : edge.path;
    mapped.push({ ...edge, from, to, path });
    if (!edge.external) called.add(to);
  }
  const edges = dedupe(mapped);

  const canBeEntered = enterableServices(ctx.specData);

  const workloads: AppWorkload[] = [];
  for (const [index, unit] of units.entries()) {
    const members: Workload[] = [];
    for (const id of unit.serviceIds) {
      const member = workloadById.get(id);
      if (member) members.push(member);
    }
    workloads.push(mergeApp(unit, index, Number.isFinite(basePort) ? basePort : 3000, members, called, canBeEntered, warnings, conflicts));
  }

  const appNames = new Map<string, string>();
  for (const [serviceName, unit] of appOf) appNames.set(serviceName, unit.name);
  const toolEdges = mapToolEdges(graph.toolEdges, appNames);
  const names = new Set<string>();
  const roots = new Set<string>();
  for (const workload of workloads) {
    names.add(workload.name);
    if (workload.exposed) roots.add(workload.name);
  }
  for (const serviceId of cronStartedServices(ctx.specData)) {
    const app = appOf.get(services[serviceId]?.name ?? '');
    if (app) roots.add(app.name);
  }
  const links = collectLinks(edges, toolEdges, eventLinksOf(ctx.specData), appNames, roots);
  const unreachable = unreachableFrom([...names].sort(byText), roots, links);

  // Databases and buckets name their members by app: the role, the certificate and the object store user are the app's.
  const apps = buildAppByService(workloads);
  const renameMembers = (resource: PhysicalResource): PhysicalResource => ({ ...resource, services: mergeMembersByApp(resource.services, apps) });
  const databases = graph.databases.map(renameMembers);
  const buckets = graph.buckets.map(renameMembers);
  return { ...graph, workloads, databases, buckets, edges, toolEdges, unreachable, findings: [...validate(names, edges, unreachable), ...conflicts], warnings };
}
