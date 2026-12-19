import type { Plugin, PluginManifest } from "@/features/plugin";
import { pickInstalledManifest } from "@/features/plugin/pins";
import type { AccessActorType, AccessMatrixResponse } from "@core/schemas/access-control";

// Only a runtime check can honour these; the export refuses them unless an installed plugin enforces them.
const RUNTIME_ONLY: AccessActorType[] = ["ROLE", "AUTHENTICATED"];

// Like the export: any plugin that works per service (target service, or a project plugin with the service scope) whose installed version lists the type, scoped to the service.
const enforces = (plugin: Plugin, pinned: ReadonlyMap<string, PluginManifest>, serviceId: string, type: AccessActorType) => {
  if (!plugin.installation.enabled) return false;
  if (plugin.installation.serviceIds.length > 0 && !plugin.installation.serviceIds.includes(serviceId)) return false;
  const manifest = pickInstalledManifest(plugin, pinned);
  const perService = manifest?.target === "service" || (manifest?.target === "project" && manifest.scope?.includes("service") === true);
  return perService && (manifest?.contributes?.enforcesAccess ?? []).includes(type);
};

/**
 * Names of the services whose role or any-token rules no installed plugin enforces: the export would refuse them.
 * `pinned` holds the manifests of installed versions older than the catalog's (usePinnedManifests).
 */
export function findUnenforcedServices(
  data: AccessMatrixResponse,
  plugins: Plugin[],
  pinned: ReadonlyMap<string, PluginManifest>,
): string[] {
  const serviceOf = new Map(data.endpoints.map((endpoint) => [endpoint.id, endpoint.serviceId]));
  const needed = new Map<string, Set<AccessActorType>>();
  for (const entry of data.entries) {
    if (!RUNTIME_ONLY.includes(entry.actorType) || (entry.actorType === "ROLE" && !entry.allowed)) continue;
    const serviceId = serviceOf.get(entry.endpointId);
    if (serviceId === undefined) continue;
    needed.set(serviceId, (needed.get(serviceId) ?? new Set()).add(entry.actorType));
  }
  const label = new Map(data.actors.filter((actor) => actor.type === "SERVICE").map((actor) => [actor.ref, actor.label]));
  return [...needed]
    .filter(([serviceId, types]) => [...types].some((type) => !plugins.some((plugin) => enforces(plugin, pinned, serviceId, type))))
    .map(([serviceId]) => label.get(serviceId) ?? serviceId)
    .sort();
}
