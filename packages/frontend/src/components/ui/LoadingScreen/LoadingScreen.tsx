"use client";

import { Loader2 } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./LoadingScreen.module.scss";

interface LoadingScreenProps {
  message?: string;
}

export default function LoadingScreen({ message }: LoadingScreenProps) {
  const t = useT("ui");
  return (
    // Spinner is aria-hidden, or it reads as a second, nameless graphic (WCAG 2.2 SC 4.1.3).
    <div className={styles.wrapper} role="status" aria-live="polite">
      <Loader2 size={28} className={styles.spinner} aria-hidden="true" />
      <span className={styles.message}>{message ?? t("loading")}</span>
    </div>
  );
}
