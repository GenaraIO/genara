"use client";

import { useT } from "@/i18n";
import type { AccessLevel } from "../../canvas";
import styles from "./FlowCanvas.module.scss";

type Props = { origin: string; target: string; connectionId: string; isNew: boolean; access?: AccessLevel };

/** The connection one selected edge stands for; removing the edge takes it out of this flow only. */
export default function EdgeInspector({ origin, target, connectionId, isNew, access }: Props) {
  const t = useT("flow");
  return (
    <section className={styles.inspector} aria-label={t("inspector.label")}>
      <span className={styles.inspectorEyebrow}>{t("inspector.label")}</span>
      <span className={styles.inspectorTitle}>
        {origin} → {target}
      </span>
      {access ? <span className={styles.inspectorHint}>{t(`access.${access}`)}</span> : null}
      <code className={styles.inspectorHint}>{isNew ? t("inspector.new") : connectionId}</code>
      <p className={styles.inspectorHint}>{t("inspector.hint")}</p>
    </section>
  );
}
