"use client";

import { AssistantChat } from "@/features/assistant";
import { useProjectId } from "@/features/project";

export default function ProjectAssistantPage() {
  const projectId = useProjectId();
  return <AssistantChat projectId={projectId} />;
}
