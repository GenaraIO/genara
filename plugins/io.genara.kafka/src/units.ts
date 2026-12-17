// A verbatim copy lives in every plugin that writes per app (plugins/*/src/units.ts); plugins/catalog-checks keeps the copies equal.
import { mergeConfig, type PluginConfig, type PluginContext, type ServiceGroup } from '@genara-io/plugin-sdk';

/** One app that io.genara.nestjs writes: `dir` is always services/<name>, `grouped` is true for a group (a module per service, routes under the folder of the service). */
export type Unit = { name: string; dir: string; serviceIds: string[]; grouped: boolean };

type SpecReference = { id: string; configuration?: unknown; serviceIds?: string[]; serviceConfiguration?: Record<string, { options?: Record<string, unknown> }> };

/** The entry of a plugin in the spec, found by its path or by its registry pin. */
export function referenceOf(ctx: PluginContext, pluginId: string): SpecReference | undefined {
  const artifactId = ctx.plugins.get(pluginId)?.artifactId;
  return ((ctx.specData.plugins ?? []) as SpecReference[]).find((entry) => entry.id === pluginId || entry.id === artifactId);
}

/** The apps io.genara.nestjs writes, read off its groups in the spec: a group in services/<name>, every other service on its own in services/<name>. */
export function unitsOf(ctx: PluginContext): Unit[] {
  const nestjs = referenceOf(ctx, 'genara/nestjs');
  // The services io.genara.nestjs serves: its own scope, empty meaning every service.
  const services = Object.values(ctx.specData.services ?? {})
    .filter((service) => Boolean(service.id) && (!nestjs?.serviceIds?.length || nestjs.serviceIds.includes(service.id!)))
    .sort((left, right) => left.name.localeCompare(right.name));
  const info = ctx.plugins.get('genara/nestjs');
  const config = info ? mergeConfig(info.manifest, nestjs?.configuration as never) : undefined;
  const groups = (config?.options.groups ?? []) as ServiceGroup[];
  const byId = new Map(services.map((service) => [service.id!, service]));
  const grouped = new Set<string>();
  const units: Unit[] = [];
  for (const group of groups) {
    const members = group.serviceIds.flatMap((id) => byId.get(id) ?? []);
    if (members.length === 0) continue;
    for (const member of members) grouped.add(member.id!);
    units.push({ name: group.name, dir: `services/${group.name}`, serviceIds: members.map((member) => member.id!), grouped: true });
  }
  for (const service of services) if (!grouped.has(service.id!)) units.push({ name: service.name, dir: `services/${service.name}`, serviceIds: [service.id!], grouped: false });
  return units;
}

/** An app is in the scope of a plugin when the scope is empty or holds one of its services. */
export const inScope = (unit: Unit, scope: string[] | undefined): boolean => !scope?.length || unit.serviceIds.some((id) => scope.includes(id));

/** The path inside an app. */
export const inUnit = (unit: Unit, path: string): string => `${unit.dir}/${path}`;

/** The options of a plugin for one app: the project's, with the override of its service for an app on its own. A group takes the project's. */
export function optionsFor(ctx: PluginContext, own: SpecReference | undefined, unit: Unit): PluginConfig['options'] {
  const override = !unit.grouped ? own?.serviceConfiguration?.[unit.serviceIds[0]!]?.options : undefined;
  return { ...ctx.config.options, ...override } as PluginConfig['options'];
}

/** The endpoints of an app that something outside it calls: an actor, or a service of another app. Only these have a route when the app is a group. */
export function exposedEndpointIds(ctx: PluginContext, unit: Unit): Set<string> {
  const endpoints = ctx.specData.endpoints ?? {};
  const processes = ctx.specData.processes ?? {};
  const inside = new Set(unit.serviceIds);
  const exposed = new Set<string>();
  for (const workflow of Object.values(ctx.specData.workflows ?? {})) {
    const elements = workflow.elements ?? {};
    for (const connector of Object.values(workflow.connectors ?? {})) {
      const origin = elements[connector.originId];
      const target = elements[connector.destinationId];
      if (!origin || (target?.type !== 'endpoint' && target?.type !== 'service')) continue;
      const owner = target.type === 'endpoint' ? endpoints[target.endpointId]?.serviceId : target.serviceId;
      if (!owner || !inside.has(owner)) continue;
      const from = origin.type === 'service' ? origin.serviceId : origin.type === 'endpoint' ? endpoints[origin.endpointId]?.serviceId : origin.type === 'process' ? processes[origin.processId]?.serviceId : undefined;
      if (origin.type !== 'actor' && (!from || inside.has(from))) continue;
      // An arrow into a whole service reaches every endpoint of it.
      if (target.type === 'endpoint') exposed.add(target.endpointId);
      else for (const [id, endpoint] of Object.entries(endpoints)) if (endpoint.serviceId === owner) exposed.add(id);
    }
  }
  return exposed;
}

/** The pipeline file of an app, next to it. */
export const ciFileOf = (unit: Unit): string => `${unit.dir}/.gitlab-ci.yml`;
