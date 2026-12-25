"use client";

import { useConnections } from "@/features/graph/hooks";
import { useMemo } from "react";
import { useActors } from "@/features/actor";
import { useServiceDependencies } from "@/features/connection";
import { useDataTypes } from "@/features/data-type";
import { useResources } from "@/features/database";
import { useProjectEndpoints, type EndpointResponse } from "@/features/endpoint";
import { findServiceFramework, listFrameworks, usePlugins } from "@/features/plugin";
import { useProjectActivity } from "@/features/project";
import type { ServiceResponse } from "../types";
import { buildServiceRows } from "./rows";

// The same page of the feed the service detail reads, so both share one cached request.
const ACTIVITY_FETCH_LIMIT = 50;

const listTypeIds = (endpoint: EndpointResponse): string[] =>
  [
    endpoint.responseBody?.dataTypeId,
    ...(endpoint.responseDataTypes ?? []).map((entry) => entry.dataTypeId),
    endpoint.queryParamDatatypeId,
    endpoint.pathParamDatatypeId,
    endpoint.bodyDatatypeId,
    endpoint.headerDatatypeId,
    endpoint.formDatatypeId,
  ].filter((id): id is string => Boolean(id));

export function useServiceRows(projectId: string, services: ServiceResponse[]) {
  const serviceIds = useMemo(() => services.map((service) => service.id), [services]);
  const { endpointsByService } = useProjectEndpoints(projectId, serviceIds);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { data: plugins = [] } = usePlugins(projectId);
  const { data: connections = [] } = useConnections(projectId);
  const { data: actors = [] } = useActors(projectId);
  const { data: databases = [] } = useResources(projectId, "databases");
  const { data: dependencies = [] } = useServiceDependencies(projectId);
  const { data: feed = [] } = useProjectActivity(projectId, { limit: ACTIVITY_FETCH_LIMIT });

  const frameworks = useMemo(() => listFrameworks(plugins).filter((framework) => framework.enabled), [plugins]);

  const rows = useMemo(() => {
    const knownTypes = new Set(dataTypes.map((dataType) => dataType.id));
    const endpointIdsByService: Record<string, string[]> = {};
    const typeCountByService: Record<string, number> = {};
    for (const service of services) {
      const endpoints = endpointsByService[service.id] ?? [];
      endpointIdsByService[service.id] = endpoints.map((endpoint) => endpoint.id);
      typeCountByService[service.id] = new Set(endpoints.flatMap(listTypeIds).filter((id) => knownTypes.has(id))).size;
    }
    return buildServiceRows({
      services,
      endpointIdsByService,
      typeCountByService,
      frameworkByService: new Map(services.map((service) => [service.id, findServiceFramework(plugins, service.id)])),
      connections,
      actors,
      databases,
      dependencies,
      feed,
    });
  }, [services, endpointsByService, dataTypes, plugins, connections, actors, databases, dependencies, feed]);

  return { rows, frameworks, databases };
}
