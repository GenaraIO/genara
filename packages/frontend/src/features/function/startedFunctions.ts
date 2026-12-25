import type { ConnectionResponse } from "@core/schemas/connection";

/** The ids of the functions each job starts: every connection from a cron job to a function. */
export function groupStartedFunctions(connections: ConnectionResponse[]): Map<string, Set<string>> {
  const started = new Map<string, Set<string>>();
  for (const connection of connections) {
    if (connection.from.type !== "cronJob" || connection.to.type !== "function") continue;
    started.set(connection.from.id, (started.get(connection.from.id) ?? new Set()).add(connection.to.id));
  }
  return started;
}
