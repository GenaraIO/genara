import type { PluginInstallation } from "./api";

type Group = { name: string; serviceIds: string[] };

/** A note for new services outside every genara/nestjs group: a group stays at the root only while it holds every service. */
export function buildGroupNote(installations: PluginInstallation[], serviceIds: string[]): string | undefined {
  const nest = installations.find((row) => row.enabled && row.pluginId.endsWith("/nestjs"));
  const groups = ((nest?.config as { options?: { groups?: Group[] } } | undefined)?.options?.groups ?? []).filter((group) => group.serviceIds.length > 0);
  const outside = serviceIds.filter((id) => !groups.some((group) => group.serviceIds.includes(id)));
  if (groups.length === 0 || outside.length === 0) return undefined;
  const names = groups.map((group) => group.name).join(", ");
  return `${outside.length === 1 ? "This service is" : `${outside.length} new services are`} in no genara/nestjs group (groups: ${names}). A group renders at the project root only while it holds every service, so the next render moves it under services/<group>. To keep the layout, add the service id to the group's serviceIds with update_plugin.`;
}
