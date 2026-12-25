"use client";

import { useT } from "@/i18n";
import styles from "./canvas.module.scss";

/** Tells how several cards are chosen, and what can be done once they are. */
export default function SelectHint({ count }: { count: number }) {
  const t = useT("connection");
  return (
    <p className={styles.selectHint}>
      {count > 1 ? (
        t("select.several", { count })
      ) : (
        <>
          <kbd>⇧ Shift</kbd> {t("select.hint")}
        </>
      )}
    </p>
  );
}
