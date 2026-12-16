"use client";

import { use } from "react";
import { ResourceDetail, useResources } from "@/features/database";
import { useProjectAddress, useProjectId } from "@/features/project";
import { ROUTES } from "@/utils/routes";
import { useNamedEntity } from "@/utils/useNamedEntity";

type PageProps = { params: Promise<{ projectSlug: string; databaseId: string }> };

export default function DatabasePage({ params }: PageProps) {
  const { projectSlug, databaseId } = use(params);
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const databases = useResources(projectId, "databases");
  const database = useNamedEntity(databases.data, databaseId, (name) => ROUTES.projectDatabase(ref, name));
  return <ResourceDetail projectId={projectId} projectRef={ref} kind="databases" id={database?.id ?? databaseId} />;
}
