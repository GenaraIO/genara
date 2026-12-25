import type { ActivityFeedEntry } from "@/features/project";
import { ROUTES, type ProjectRef } from "@/utils/routes";

// Null when there is nothing to open: the entity is gone, or its page needs a parent the feed lacks.
export function entityHref(
  ref: ProjectRef,
  latest: ActivityFeedEntry,
  endpointServiceId?: string,
): string | null {
  if (latest.action === "DELETED") return null;

  switch (latest.entityType) {
    case "DATA_TYPE":
      return ROUTES.projectDataTypeDetail(ref, latest.entityId);
    case "SERVICE":
      return ROUTES.projectService(ref, latest.entityId);
    case "ENDPOINT":
      return endpointServiceId
        ? ROUTES.projectService(ref, endpointServiceId)
        : ROUTES.projectEndpoints(ref);
    case "ENVIRONMENT_VARIABLE":
      return ROUTES.projectEnvironmentVariable(ref, latest.entityName);
    case "DATABASE":
      return ROUTES.projectDatabase(ref, latest.entityId);
    case "EXTERNAL_TOOL":
      return ROUTES.projectTools(ref);
    case "ENUM":
      return ROUTES.projectEnums(ref);
    case "TABLE":
    case "COLLECTION":
      return ROUTES.projectDatabases(ref);
    case "RELATION":
      return ROUTES.projectDataTypes(ref);
    case "PROJECT":
      return ROUTES.projectOverview(ref);
    case "EVENT":
      return ROUTES.projectEvents(ref);
    case "FUNCTION":
    case "CRON_JOB":
      return ROUTES.projectFunctions(ref);
    case "FLOW":
      return ROUTES.projectFlow(ref, latest.entityId);
    case "CONNECTION":
      return ROUTES.projectConnections(ref);
    case "ACTOR":
      return ROUTES.projectActors(ref);
    case "WORKLOAD":
      return ROUTES.projectWorkloads(ref);
    case "PLUGIN":
      return ROUTES.projectPlugins(ref);
  }
}
