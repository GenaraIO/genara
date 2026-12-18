"use client";

import { useState } from "react";
import { useProject } from "../../hooks";
import type { ProjectResponse } from "../../types";
import DuplicateProjectModal from "../DuplicateProjectModal";
import { useT } from "@/i18n";
import styles from "./ProjectDuplicate.module.scss";

interface ProjectDuplicateProps {
  projectId: string;
}

export default function ProjectDuplicate({ projectId }: ProjectDuplicateProps) {
  const t = useT("project");
  const { data: project } = useProject(projectId);
  const [duplicating, setDuplicating] = useState<ProjectResponse | null>(null);

  return (
    <div className={styles.card}>
      <div className={styles.text}>
        <h3 className={styles.title}>{t("dupCard.title")}</h3>
        <p className={styles.description}>{t("dupCard.text")}</p>
      </div>
      <button
        type="button"
        className="secondary-button small-button"
        onClick={() => setDuplicating(project ?? null)}
        disabled={!project}>
        {t("card.duplicate")}
      </button>
      <DuplicateProjectModal project={duplicating} onClose={() => setDuplicating(null)} />
    </div>
  );
}
