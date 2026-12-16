"use client";

import { use } from "react";
import { ToolDetail, useExternalTools } from "@/features/external-tool";
import { useProjectAddress, useProjectId } from "@/features/project";
import { ROUTES } from "@/utils/routes";
import { useNamedEntity } from "@/utils/useNamedEntity";

type PageProps = { params: Promise<{ projectSlug: string; toolId: string }> };

export default function ToolPage({ params }: PageProps) {
  const { projectSlug, toolId } = use(params);
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const tools = useExternalTools(projectId);
  const tool = useNamedEntity(tools.data, toolId, (name) => ROUTES.projectTool(ref, name));
  return <ToolDetail projectId={projectId} projectRef={ref} id={tool?.id ?? toolId} />;
}
