"use client";

import { ExternalLink, Lock } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./YourPlugins.module.scss";

// plugin-service lists no uploads per owner yet, so the table starts empty.
export default function YourPlugins() {
  const t = useT("plugin");
  return (
    <div className={styles.root}>
      <div className={styles.table} role="table" aria-label={t("yours.table")}>
        <div className={styles.headRow} role="row">
          <span role="columnheader">{t("yours.plugin")}</span>
          <span role="columnheader">{t("yours.visibility")}</span>
          <span role="columnheader">{t("yours.usedIn")}</span>
          <span role="columnheader">{t("yours.updated")}</span>
          <span role="columnheader" aria-label={t("yours.actions")} />
        </div>
        <div className={styles.emptyRow} role="row">
          <span role="cell">{t("yours.empty")}</span>
        </div>
      </div>

      <div className={styles.cards}>
        <section className={styles.card}>
          <span className={styles.cardTitle}>
            <Lock size={15} className={styles.privateIcon} />
            {t("yours.private")}
          </span>
          <p className={styles.cardText}>{t("yours.privateText")}</p>
        </section>
        <section className={styles.card}>
          <span className={styles.cardTitle}>
            <ExternalLink size={15} className={styles.publicIcon} />
            {t("yours.public")}
          </span>
          <p className={styles.cardText}>{t("yours.publicText")}</p>
        </section>
      </div>
    </div>
  );
}
