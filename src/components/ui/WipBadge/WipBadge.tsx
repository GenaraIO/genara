"use client";

import { useT } from "@/i18n";
import styles from "./WipBadge.module.scss";

export interface WipBadgeProps {
  label?: string;
  title?: string;
}

export default function WipBadge({ label, title }: WipBadgeProps) {
  const t = useT("ui");
  return (
    <span className={styles.badge} title={title}>
      {label ?? t("wip")}
    </span>
  );
}
