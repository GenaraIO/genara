"use client";

import { useParams } from "next/navigation";
import { ConnectionNode } from "@/features/connection";
import { useProjectAddress, useProjectId } from "@/features/project";

export default function ConnectionsPage() {
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  return <ConnectionNode projectId={projectId} projectRef={ref} />;
}
