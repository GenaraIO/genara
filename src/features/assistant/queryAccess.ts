"use client";

import type { QueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";

// Tools run outside React and cannot call useQueryClient; AssistantDock hands it over on mount.
let client: QueryClient | null = null;

export function setAssistantQueryClient(next: QueryClient): void {
  client = next;
}

export type WriteKind = "service" | "dataType" | "endpoint" | "environmentVariable";

export async function refreshAfterWrite(kind: WriteKind, projectId: string): Promise<void> {
  if (!client) return;
  const keys = {
    service: qk.services(projectId),
    dataType: qk.dataTypes(projectId),
    endpoint: qk.endpointsPrefix(projectId),
    environmentVariable: qk.environmentVariables(projectId),
  } as const;
  await client.invalidateQueries({ queryKey: keys[kind] });
  await client.invalidateQueries({ queryKey: qk.projectActivityPrefix(projectId) });
}

// An MCP call does not say what it touched, so everything the project shows is refetched.
export async function refreshProject(projectId: string): Promise<void> {
  if (!client) return;
  const keys = [
    qk.project(projectId),
    qk.services(projectId),
    qk.dataTypes(projectId),
    qk.dataTypeReferences(projectId),
    qk.endpointsPrefix(projectId),
    qk.environmentVariables(projectId),
    qk.projectActivityPrefix(projectId),
  ];
  await Promise.all(keys.map((queryKey) => client!.invalidateQueries({ queryKey })));
}
