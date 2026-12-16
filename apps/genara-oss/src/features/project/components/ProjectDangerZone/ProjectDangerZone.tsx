"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useProject } from "../../hooks";
import type { ProjectResponse } from "../../types";
import DeleteProjectModal from "../DeleteProjectModal";
import { useT } from "@/i18n";
import styles from "./ProjectDangerZone.module.scss";

interface ProjectDangerZoneProps {
  projectId: string;
}

export default function ProjectDangerZone({ projectId }: ProjectDangerZoneProps) {
  const t = useT("project");
  const router = useRouter();
  const { data: project } = useProject(projectId);
  const [deleting, setDeleting] = useState<ProjectResponse | null>(null);

  if (!project) return <p className={styles.loading}>{t("danger.loading")}</p>;

  return (
    <div className={styles.dangerZone}>
      <header>
        <h2 className={styles.title}>{t("danger.title")}</h2>
        <p className={styles.subtitle}>{t("danger.subtitle")}</p>
      </header>

      <div className={styles.cards}>
        <div className={`${styles.card} ${styles.cardDanger}`}>
          <div className={styles.rowText}>
            <h3 className={styles.rowTitle}>{t("danger.deleteTitle")}</h3>
            <p className={styles.rowDescription}>{t("danger.deleteText")}</p>
          </div>
          <button
            type="button"
            className="danger-outline-button small-button"
            onClick={() => setDeleting(project)}>
            {t("danger.delete")}
          </button>
        </div>
      </div>

      <DeleteProjectModal
        project={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => router.push("/projects")}
      />
    </div>
  );
}
