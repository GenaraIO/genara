"use client";

import { useParams } from "next/navigation";
import { FlowDraftView } from "@/features/flow";
import { useProjectAddress, useProjectId } from "@/features/project";

export default function FlowDraftPage() {
  const { projectSlug, draftId } = useParams<{ projectSlug: string; draftId: string }>();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  return <FlowDraftView key={draftId} projectId={projectId} projectRef={ref} draftId={draftId} />;
}
