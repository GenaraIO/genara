import type { Workflow, WorkflowPalette } from "./api";

const SHOWN = 10;

const formatNames = (labels: string[]): string =>
  labels.length > SHOWN ? `${labels.slice(0, SHOWN).join(", ")} and ${labels.length - SHOWN} more` : labels.join(", ");

/** A note on what no workflow arrow reaches yet: such an endpoint gets no route, such a database no client. */
export function buildReachNote(workflows: Workflow[], palette: WorkflowPalette): string | undefined {
  const reachedEndpoints = new Set<string>();
  const reachedServices = new Set<string>();
  const reachedDatabases = new Set<string>();
  for (const workflow of workflows) {
    const byId = new Map(workflow.elements.map((element) => [element.id, element]));
    for (const connector of workflow.connectors) {
      const target = byId.get(connector.destinationId);
      if (!target?.refId || !byId.has(connector.originId)) continue;
      if (target.type === "endpoint") reachedEndpoints.add(target.refId);
      if (target.type === "service") reachedServices.add(target.refId);
      if (target.type === "database") reachedDatabases.add(target.refId);
    }
  }
  const endpoints = palette.endpoints
    .filter((endpoint) => !reachedEndpoints.has(endpoint.id) && !(endpoint.serviceId && reachedServices.has(endpoint.serviceId)))
    .map((endpoint) => endpoint.label);
  const databases = palette.databases.filter((database) => !reachedDatabases.has(database.id)).map((database) => database.label);
  const parts = [
    ...(endpoints.length > 0
      ? [`No arrow reaches ${endpoints.length === 1 ? "the endpoint" : `${endpoints.length} endpoints`} ${formatNames(endpoints)}, neither into the endpoint nor into its whole service: a render gives ${endpoints.length === 1 ? "it" : "them"} no route. Draw an arrow from the actor World (public) or a calling service.`]
      : []),
    ...(databases.length > 0
      ? [`No arrow reaches the database ${formatNames(databases)}: no service gets a client for it. Draw an arrow from the service, or one of its endpoints or processes, into it.`]
      : []),
  ];
  return parts.length > 0 ? parts.join(" ") : undefined;
}
