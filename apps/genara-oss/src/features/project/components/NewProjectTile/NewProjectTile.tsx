"use client";

import { Plus } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./NewProjectTile.module.scss";

/** The last cell of the project grid: start a project here. */
export default function NewProjectTile({ onCreate }: { onCreate: () => void }) {
  const t = useT("project");

  return (
    <div className={styles.tile}>
      <button type="button" className={styles.create} onClick={onCreate}>
        <span className={styles.plus} aria-hidden="true">
          <Plus size={16} />
        </span>
        <span className={styles.label}>{t("card.newProject")}</span>
      </button>
    </div>
  );
}
