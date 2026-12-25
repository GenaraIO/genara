"use client";

import { TriangleAlert } from "lucide-react";
import { KIND_ICON } from "@/features/graph/components/KindMark";
import type { RefView } from "@core/schemas/flow";
import { useT } from "@/i18n";
import styles from "./ConnectionList/ConnectionList.module.scss";

/** One end of a connection: its kind, what it is called and where it lives. */
export default function RefChip({ end }: { end: RefView }) {
  const t = useT("connection");
  const Icon = KIND_ICON[end.type];
  return (
    <span className={`${styles.ref} ${end.missing ? styles.refMissing : ""}`} title={`${t(`kind.${end.type}`)} · ${end.label || end.id}`}>
      <Icon size={13} strokeWidth={1.8} aria-label={t(`kind.${end.type}`)} />
      <span className={styles.refLabel}>{end.missing ? t("missing") : end.label}</span>
      {end.detail && !end.missing ? <span className={styles.refDetail}>{end.detail}</span> : null}
      {end.missing ? <TriangleAlert size={12} /> : null}
    </span>
  );
}
