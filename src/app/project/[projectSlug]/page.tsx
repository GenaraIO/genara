"use client";

import { use } from "react";
import { useProjectAddress, useProjectId } from "@/features/project";
import { ProjectOverview } from "@/features/project-overview";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

export default function ProjectPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const projectId = useProjectId();
  // From the same two cached lookups the layout did: either half of the URL can be an alias.
  const { ref } = useProjectAddress(projectSlug);

  return <ProjectOverview projectId={projectId} projectRef={ref} />;
}
