import type { QueryClient } from "@tanstack/react-query";
import { qk } from "./queryKeys";

/** Every "may this go" check of the project, whatever kind it asks about: `[<kind>CanDelete, projectId, ...]`. */
const isDeleteCheck = (key: readonly unknown[], projectId: string) => typeof key[0] === "string" && key[0].endsWith("CanDelete") && key[1] === projectId;

/**
 * After any change to an element, a workload, a connection or a flow. The lists name each other (a flow and a connection
 * name their ends, a service counts its endpoints, deleting one takes others along), so they all go stale together; only
 * what is on the screen loads again. A new kind of element is added here and nowhere else.
 */
export async function refreshElements(queryClient: QueryClient, projectId: string): Promise<void> {
  await Promise.all([
    ...[
      qk.services(projectId),
      qk.workloads(projectId),
      qk.endpointsPrefix(projectId),
      qk.functions(projectId),
      qk.events(projectId),
      qk.cronJobs(projectId),
      qk.actors(projectId),
      qk.externalTools(projectId),
      qk.resources(projectId, "databases"),
      qk.connections(projectId),
      qk.serviceDependencies(projectId),
      qk.flowPalette(projectId),
      qk.dataTypeReferences(projectId),
      // A new element joins the plugins that have all others of its type.
      qk.plugins(projectId),
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    // exact: the canvas states share the prefix, and refetching one would reset an open canvas.
    queryClient.invalidateQueries({ queryKey: qk.flows(projectId), exact: true }),
    queryClient.invalidateQueries({ predicate: ({ queryKey }) => isDeleteCheck(queryKey, projectId) }),
  ]);
}
