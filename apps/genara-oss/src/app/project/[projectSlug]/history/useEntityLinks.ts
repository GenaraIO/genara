"use client";

import { useCallback, useMemo } from "react";
import type { ActivityFeedEntry } from "@/features/project";
import { useServices } from "@/features/service";
import { useProjectEndpoints } from "@/features/endpoint";
import type { ProjectRef } from "@/utils/routes";
import { entityHref } from "./ui/historyTargets";

const entityKey = (entry: ActivityFeedEntry) => `${entry.entityType}:${entry.entityId}`;

// The newest entry decides where an entity lives now: its current name, or that it is gone.
export function useEntityLinks(projectId: string, ref: ProjectRef, entries: ActivityFeedEntry[]) {
  const needsServices = entries.some((entry) => entry.entityType === "ENDPOINT");
  const { data: services = [] } = useServices(needsServices ? projectId : undefined);
  const serviceIds = useMemo(() => services.map((service) => service.id), [services]);
  const { endpointsByService } = useProjectEndpoints(projectId, serviceIds);

  const serviceIdByEndpoint = useMemo(
    () =>
      new Map(
        Object.entries(endpointsByService).flatMap(([serviceId, endpoints]) =>
          endpoints.map((endpoint) => [endpoint.id, serviceId] as const),
        ),
      ),
    [endpointsByService],
  );

  const latestByEntity = useMemo(() => {
    const latest = new Map<string, ActivityFeedEntry>();
    for (const entry of entries) {
      const seen = latest.get(entityKey(entry));
      if (!seen || entry.version > seen.version) latest.set(entityKey(entry), entry);
    }
    return latest;
  }, [entries]);

  const serviceIdOf = useCallback(
    (endpointId: string) => serviceIdByEndpoint.get(endpointId),
    [serviceIdByEndpoint],
  );

  const hrefOf = useCallback(
    (entry: ActivityFeedEntry) =>
      entityHref(ref, latestByEntity.get(entityKey(entry)) ?? entry, serviceIdOf(entry.entityId)),
    [ref, latestByEntity, serviceIdOf],
  );

  return { hrefOf, serviceIdOf };
}
