"use client";

import { createContext, useContext, type ReactNode } from "react";

const ProjectIdContext = createContext<string | undefined>(undefined);

export function ProjectIdProvider({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  return <ProjectIdContext.Provider value={projectId}>{children}</ProjectIdContext.Provider>;
}

// Resolved once in the project layout; pages read it here instead of re-resolving the slug.
export function useProjectId(): string {
  const projectId = useContext(ProjectIdContext);
  if (projectId === undefined) {
    throw new Error("useProjectId must be used within a ProjectIdProvider");
  }
  return projectId;
}
