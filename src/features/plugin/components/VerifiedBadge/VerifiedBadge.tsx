"use client";

import { BadgeCheck } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./VerifiedBadge.module.scss";

interface VerifiedBadgeProps {
  verified?: boolean;
  size?: number;
}

export default function VerifiedBadge({ verified, size = 13 }: VerifiedBadgeProps) {
  const t = useT("plugin");
  if (!verified) return null;

  const label = t("verified.label");
  return (
    <span className={styles.badge} role="img" aria-label={label} title={label}>
      <BadgeCheck size={size} />
    </span>
  );
}
