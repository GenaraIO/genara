"use client";

import { useParams } from "next/navigation";
import { AccessScreen } from "@/features/connection";
import { useProjectAddress, useProjectId } from "@/features/project";

export default function ConnectionsAccessPage() {
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  return <AccessScreen projectId={projectId} projectRef={ref} />;
}
