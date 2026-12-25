"use client";

import { use, type ReactNode } from "react";
import { ConnectionsFrame } from "@/features/connection";
import { useProjectAddress, useProjectId } from "@/features/project";

type LayoutProps = { children: ReactNode; params: Promise<{ projectSlug: string }> };

/** All access of the project: as a graph, as lists to change it, and the actors that call from outside. */
export default function ConnectionsLayout({ children, params }: LayoutProps) {
  const { projectSlug } = use(params);
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  return (
    <ConnectionsFrame projectId={projectId} projectRef={ref}>
      {children}
    </ConnectionsFrame>
  );
}
