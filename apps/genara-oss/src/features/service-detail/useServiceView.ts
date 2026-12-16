"use client";

import { useCallback, useMemo } from "react";
import { useDataTypeReferences, useDataTypes } from "@/features/data-type";
import { useResources, type AccessLevel, type ResourceResponse } from "@/features/database";
import { useServiceEndpoints } from "@/features/endpoint";
import { useEnvironmentVariables } from "@/features/environment-variable";
import { useEvents } from "@/features/event";
import { useServiceProcesses, type ProcessResponse } from "@/features/process";
import {
  covers,
  hasUpdate,
  servicePlugins,
  usePlugins,
  type Plugin,
  type ServiceScopePlugin,
} from "@/features/plugin";
import { useProjectActivity, type ActivityFeedEntry } from "@/features/project";
import { useService, useServices, type ServiceResponse } from "@/features/service";
import { useServiceDependencies, useWorkflowPalette, useWorkflows } from "@/features/workflow";
import { translate } from "@/i18n";
import {
  attentionItems,
  endpointRows,
  serviceActivity,
  serviceEvents,
  serviceVariables,
  typeRows,
  type AttentionItem,
  type EndpointRow,
  type EventRow,
  type TypeRow,
  type VariableRow,
} from "./model";

const ACTIVITY_FETCH_LIMIT = 50;

export type WorkflowRef = { id: string; name: string };

export type Connection = { service: ServiceResponse; workflows: WorkflowRef[] };

export type DatabaseLink = {
  id: string;
  name: string;
  level: AccessLevel;
  workflows: WorkflowRef[];
};

export type ServicePluginRow = ServiceScopePlugin & {
  plugin: Plugin;
  on: boolean;
  update: string | null;
};

export type ServiceView = {
  service: ServiceResponse;
  services: ServiceResponse[];
  endpoints: EndpointRow[];
  types: TypeRow[];
  events: EventRow[];
  processes: ProcessResponse[];
  variables: VariableRow[];
  plugins: ServicePluginRow[];
  uses: Connection[];
  usedBy: Connection[];
  databases: DatabaseLink[];
  attention: AttentionItem[];
  activity: ActivityFeedEntry[];
  activityError: boolean;
  actorName: (actorId: string | null) => string;
  isViewer: (actorId: string | null) => boolean;
};

function linksOf(list: ResourceResponse[], serviceId: string): DatabaseLink[] {
  return list.flatMap((resource): DatabaseLink[] => {
    const access = resource.access.find((entry) => entry.serviceId === serviceId);
    return access ? [{ id: resource.id, name: resource.name, level: access.level, workflows: access.workflows }] : [];
  });
}

export function useServiceView(projectId: string, serviceId: string) {
  const { data: service, error } = useService(projectId, serviceId);
  const { data: services = [] } = useServices(projectId);
  const { data: endpoints = [] } = useServiceEndpoints(projectId, serviceId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { data: references = {} } = useDataTypeReferences(projectId);
  const { data: events = [] } = useEvents(projectId);
  const { data: processList = [] } = useServiceProcesses(projectId, serviceId);
  const { data: workflows = [] } = useWorkflows(projectId);
  const { data: palette } = useWorkflowPalette(projectId);
  const { data: variables = [] } = useEnvironmentVariables(projectId);
  const { data: plugins = [] } = usePlugins(projectId);
  const { data: dependencies = [] } = useServiceDependencies(projectId);
  const { data: databaseList = [] } = useResources(projectId, "databases");
  const { data: feed = [], isError: activityError } = useProjectActivity(projectId, {
    limit: ACTIVITY_FETCH_LIMIT,
  });

  const typeNames = useMemo(
    () => new Map(dataTypes.map((dataType) => [dataType.id, dataType.name])),
    [dataTypes],
  );
  const serviceName = service?.name ?? "";

  const endpointView = useMemo(() => endpointRows(endpoints, typeNames), [endpoints, typeNames]);
  const typeView = useMemo(
    () => typeRows(dataTypes, endpoints, references, serviceName),
    [dataTypes, endpoints, references, serviceName],
  );
  const eventView = useMemo(
    () => serviceEvents({ serviceId, events, workflows, palette, typeNames }),
    [serviceId, events, workflows, palette, typeNames],
  );
  const processView = useMemo(
    () => [...processList].sort((a, b) => a.name.localeCompare(b.name)),
    [processList],
  );
  const variableView = useMemo(
    () => serviceVariables(variables, serviceId),
    [variables, serviceId],
  );

  const pluginView = useMemo(() => {
    const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin]));
    return servicePlugins(plugins).flatMap((scope): ServicePluginRow[] => {
      const plugin = byId.get(scope.id);
      if (!plugin) return [];
      return [
        {
          ...scope,
          plugin,
          on: covers(scope, serviceId),
          update: hasUpdate(plugin) ? plugin.manifest.version : null,
        },
      ];
    });
  }, [plugins, serviceId]);

  const { uses, usedBy } = useMemo(() => {
    const byId = new Map(services.map((entry) => [entry.id, entry]));
    const collect = (
      edges: typeof dependencies,
      other: (edge: (typeof dependencies)[number]) => string,
    ) =>
      edges.flatMap((edge): Connection[] => {
        const found = byId.get(other(edge));
        return found ? [{ service: found, workflows: edge.workflows }] : [];
      });
    return {
      uses: collect(
        dependencies.filter((edge) => edge.fromServiceId === serviceId),
        (edge) => edge.toServiceId,
      ),
      usedBy: collect(
        dependencies.filter((edge) => edge.toServiceId === serviceId),
        (edge) => edge.fromServiceId,
      ),
    };
  }, [services, dependencies, serviceId]);

  const databases = useMemo(() => linksOf(databaseList, serviceId), [databaseList, serviceId]);

  const activity = useMemo(
    () => serviceActivity(feed, serviceId, new Set(endpoints.map((endpoint) => endpoint.id))),
    [feed, serviceId, endpoints],
  );

  const actorName = useCallback((actorId: string | null): string => {
    if (!actorId) return translate("serviceDetail", "actor.system");
    if (actorId === "deleted-user") return translate("serviceDetail", "actor.deleted");
    return translate("serviceDetail", "actor.you");
  }, []);
  const isViewer = useCallback((actorId: string | null): boolean => Boolean(actorId) && actorId !== "deleted-user", []);

  const attention = useMemo(
    () =>
      attentionItems({
        variables: variableView,
        endpoints: endpointView,
        events: eventView,
        pluginUpdates: pluginView
          .filter((row) => row.on && row.update)
          .map((row) => ({ pluginId: row.id, name: row.name, version: row.update! })),
      }),
    [variableView, endpointView, eventView, pluginView],
  );

  const view: ServiceView | null = service
    ? {
        service,
        services,
        endpoints: endpointView,
        types: typeView,
        events: eventView,
        processes: processView,
        variables: variableView,
        plugins: pluginView,
        uses,
        usedBy,
        databases,
        attention,
        activity,
        activityError,
        actorName,
        isViewer,
      }
    : null;

  return { view, error };
}
