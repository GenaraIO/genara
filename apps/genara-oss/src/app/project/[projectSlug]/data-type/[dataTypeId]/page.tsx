"use client";

import { use } from "react";
import { useRouter } from "next/navigation";
import { useDataTypes, DataTypeModal } from "@/features/data-type";
import { useProjectAddress, useProjectId } from "@/features/project";
import { ROUTES } from "@/utils/routes";
import { useNamedEntity } from "@/utils/useNamedEntity";
import { errorText } from "@/i18n";
import styles from "./page.module.scss";

interface PageProps {
  params: Promise<{ projectSlug: string; dataTypeId: string }>;
}

export default function DataTypeDetailPage({ params }: PageProps) {
  const { projectSlug, dataTypeId } = use(params);
  const router = useRouter();
  const projectId = useProjectId();
  // From the same two cached lookups the layout did: either half of the URL can be an alias.
  const { ref } = useProjectAddress(projectSlug);
  const { data: dataTypes = [], error } = useDataTypes(projectId);
  const dataType = useNamedEntity(dataTypes, dataTypeId, (name) => ROUTES.projectDataTypeDetail(ref, name));

  if (error) {
    return <p className={styles.errorText}>{errorText("ERR_CLIENT_DATA_TYPE_LOAD_FAILED")}</p>;
  }

  if (!dataType) return null;

  // Keyed: "Open" on a base type navigates here with another id, and the form must start over.
  return (
    <DataTypeModal
      key={dataType.id}
      projectId={projectId}
      dataType={dataType}
      onClose={() => router.push(ROUTES.projectDataTypes(ref))}
    />
  );
}
