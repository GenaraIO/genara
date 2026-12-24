"use client";

import { useParams } from "next/navigation";
import { ActorsTab } from "@/features/actor";
import { useProjectAddress, useProjectId } from "@/features/project";
import styles from "./page.module.scss";

export default function ConnectionsActorsPage() {
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  return (
    <div className={styles.actors}>
      <ActorsTab projectId={projectId} projectRef={ref} />
    </div>
  );
}
