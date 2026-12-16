"use client";

import { projectRef, type ProjectRef } from "@/utils/routes";
import { useProjectBySlug } from "./hooks";

export type ProjectAddress = {
  projectId: string;
  /** What the links on this page must use: the current slug. */
  ref: ProjectRef;
  /** What the URL actually says — different when the slug was an alias. */
  requested: ProjectRef;
  isPending: boolean;
  error: unknown;
};

export function useProjectAddress(projectSlug: string): ProjectAddress {
  const bySlug = useProjectBySlug(projectSlug);
  const requested = projectRef(projectSlug);

  if (bySlug.data) {
    return {
      projectId: bySlug.data.projectId,
      ref: projectRef(bySlug.data.slug),
      requested,
      isPending: false,
      error: null,
    };
  }
  return {
    projectId: "",
    ref: requested,
    requested,
    isPending: bySlug.isPending,
    error: bySlug.error,
  };
}
