"use client";

import { Select } from "@/components/ui";
import { useT } from "@/i18n";
import type { AccessLevel } from "../../doc";
import styles from "./WorkflowCanvas.module.scss";

type Props = { origin: string; target: string; access: AccessLevel; onChange: (access: AccessLevel) => void };

const LEVELS = ["readwrite", "read"] as const;

export default function AccessInspector({ origin, target, access, onChange }: Props) {
  const t = useT("workflow");
  const options = LEVELS.map((value) => ({ value, label: t(`access.${value}`) }));
  return (
    <section className={styles.inspector} aria-label={t("access.selected")}>
      <span className={styles.inspectorEyebrow}>{t("access.selected")}</span>
      <span className={styles.inspectorTitle}>
        {origin} → {target}
      </span>
      <Select.Root label={t("access.label")}>
        <Select.Input
          ariaLabel={t("access.label")}
          value={access}
          onValueChange={(value) => onChange(value as AccessLevel)}
          options={options}
        />
      </Select.Root>
      <p className={styles.inspectorHint}>
        {t("access.hint")}
      </p>
    </section>
  );
}
