"use client";

import { ReactNode } from "react";
import { useT } from "@/i18n";
import styles from "./PagePlaceholder.module.scss";
import PageHeader from "@/components/layout/PageHeader/PageHeader";

export interface PagePlaceholderProps {
  title: string;
  subtitle?: string;
  boxTitle?: string;
  boxDescription?: string;
  icon?: ReactNode;
}

export default function PagePlaceholder({
  title,
  subtitle,
  boxTitle,
  boxDescription,
  icon,
}: PagePlaceholderProps) {
  const t = useT("ui");
  return (
    <div className={styles.container}>
      <PageHeader title={title} subtitle={subtitle ?? t("placeholder.subtitle")} />

      <div className={styles.placeholderBox}>
        <div className={styles.boxContent}>
          {icon ? <div className={styles.icon}>{icon}</div> : null}
          <h2 className={styles.boxTitle}>{boxTitle ?? title}</h2>
          <p className={styles.boxDescription}>{boxDescription ?? t("placeholder.description")}</p>
        </div>
      </div>
    </div>
  );
}
