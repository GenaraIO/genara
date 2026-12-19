"use client";

import { use } from "react";
import { useProjectAddress, useProjectId } from "@/features/project";
import { useServices } from "@/features/service";
import { ROUTES } from "@/utils/routes";
import { useNamedEntity } from "@/utils/useNamedEntity";
import { ServiceDetail } from "@/features/service-detail";

interface PageProps {
  params: Promise<{ projectSlug: string; serviceId: string }>;
}

export default function ServiceDetailPage({ params }: PageProps) {
  const { projectSlug, serviceId } = use(params);
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const services = useServices(projectId);
  const service = useNamedEntity(services.data, serviceId, (name) => ROUTES.projectService(ref, name));
  const resolvedId = service?.id ?? serviceId;

  // Keyed by service: switching services must not carry the open tab or modal over.
  return <ServiceDetail key={resolvedId} projectId={projectId} projectRef={ref} serviceId={resolvedId} />;
}
