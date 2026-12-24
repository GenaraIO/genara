"use client";

import { useParams } from "next/navigation";
import { WorkloadDetail } from "@/features/connection";
import { useProjectAddress, useProjectId } from "@/features/project";

export default function WorkloadConnectionsPage() {
  const { projectSlug, workloadId } = useParams<{ projectSlug: string; workloadId: string }>();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  return <WorkloadDetail key={workloadId} projectId={projectId} projectRef={ref} workloadId={decodeURIComponent(workloadId)} />;
}
