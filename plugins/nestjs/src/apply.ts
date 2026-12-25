import { definePlugin, type PluginContext, type ServiceGroup } from '@genara-io/plugin-sdk';
import { writeEnvConfig } from './env-config.js';
import { applyGroup } from './group/apply-group.js';
import { writeHealth } from './health.js';
import { applyStandalone } from './standalone.js';
import { optionsFor, referenceOf } from './units.js';

type Service = PluginContext['specData']['services'][string];

export type Unit =
  | { kind: 'service'; dir: string; service: Service }
  | { kind: 'group'; name: string; dir: string; services: Service[] };

/** The apps one run writes: a group per configured group in services/<name>, every other service on its own. */
export function buildUnits(services: Service[], groups: ServiceGroup[]): Unit[] {
  const byId = new Map(services.map((service) => [service.id!, service]));
  const grouped = new Set<string>();
  const units: Unit[] = [];
  for (const group of groups) {
    const members = group.serviceIds.flatMap((id) => byId.get(id) ?? []).sort((left, right) => left.name.localeCompare(right.name));
    if (members.length === 0) continue;
    for (const member of members) grouped.add(member.id!);
    units.push({ kind: 'group', name: group.name, dir: `services/${group.name}`, services: members });
  }
  for (const service of services) if (!grouped.has(service.id!)) units.push({ kind: 'service', dir: `services/${service.name}`, service });
  return units;
}

export default definePlugin({
  async apply(ctx) {
    // The scope of this installation: empty means every service, otherwise the other services belong to other framework plugins.
    const own = referenceOf(ctx, 'genara/nestjs');
    const scope = own?.serviceIds ?? [];
    const services = Object.values(ctx.specData.services ?? {})
      .filter((service) => Boolean(service.id) && (scope.length === 0 || scope.includes(service.id!)))
      .sort((left, right) => left.name.localeCompare(right.name));
    const groups = (ctx.config.options.groups ?? []) as ServiceGroup[];
    const units = buildUnits(services, groups);
    for (const unit of units) {
      if (unit.kind === 'service') {
        const options = optionsFor(ctx, own, { name: unit.service.name, dir: unit.dir, serviceIds: [unit.service.id!], grouped: false });
        await applyStandalone(ctx, unit.service.id!, unit.dir, options.resources === true);
      }
      else await applyGroup(ctx, unit.dir, unit.services);
    }
    await writeHealth(ctx);
    await writeEnvConfig(ctx);
    // One line for all of them; a group has a main.ts of its own kind.
    const count = units.filter((unit) => unit.kind === 'service').length;
    if (count > 0) ctx.log('info', `${count} service(s)${count > 1 ? ', each a program of its own' : ''}, listening on PORT or 3020; an invalid or unknown field answers 400`);
  },
});
