"use client";

import { useMemo } from "react";
import { databaseKindSchema } from "@core/schemas/resource";
// The leaves, not the barrels: those pull editors that import this feature back (import cycle).
import { useResources } from "@/features/database/hooks";
import { useEvents } from "@/features/event/hooks";
import { useExternalTools } from "@/features/external-tool/hooks";
import { useCronJobs } from "@/features/function/hooks";
import { useServices } from "@/features/service/hooks";
import type { ListedElements } from "./elements";

/** The elements of a project a plugin can be put on. */
export function useListedElements(projectId: string): ListedElements {
  const { data: services } = useServices(projectId);
  const { data: events } = useEvents(projectId);
  const { data: databases } = useResources(projectId, "databases");
  const { data: cronJobs } = useCronJobs(projectId);
  const { data: tools } = useExternalTools(projectId);

  return useMemo(
    () => ({
      service: (services ?? []).map(({ id, name, baseUrl }) => ({ id, name, detail: baseUrl ?? undefined })),
      event: (events ?? []).map(({ id, name }) => ({ id, name })),
      database: (databases ?? []).map(({ id, name, kind }) => ({ id, name, kind: databaseKindSchema.safeParse(kind).data })),
      cronJob: (cronJobs ?? []).map(({ id, name }) => ({ id, name })),
      externalTool: (tools ?? []).map(({ id, name }) => ({ id, name })),
    }),
    [services, events, databases, cronJobs, tools],
  );
}
