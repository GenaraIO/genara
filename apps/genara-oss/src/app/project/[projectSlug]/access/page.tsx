"use client";

import { AccessScreen } from "@/features/access-control";
import { useProjectId } from "@/features/project";
import styles from "./page.module.scss";

export default function AccessPage() {
  const projectId = useProjectId();

  return (
    <div className={styles.container}>
      <AccessScreen projectId={projectId} />
    </div>
  );
}
