"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, Settings } from "lucide-react";
import type { ProjectResponse } from "@/features/project";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { intlLocale, useT } from "@/i18n";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import { descriptionParagraphs } from "../../overview";
import styles from "./ProjectOverview.module.scss";

const formatCreated = (iso: string): string =>
  new Date(iso).toLocaleDateString(intlLocale(), { day: "numeric", month: "short", year: "numeric" });

function useIsClamped(text: string | null | undefined) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [clamped, setClamped] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setClamped(element.scrollHeight > element.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);

  return { ref, clamped };
}

export default function OverviewHeader({
  project,
  projectRef,
}: {
  project: ProjectResponse;
  projectRef: ProjectRef;
}) {
  const t = useT("overview");
  const [expanded, setExpanded] = useState(false);
  const description = project.description?.trim();
  const { ref: descriptionRef, clamped } = useIsClamped(expanded ? null : description);

  return (
    <header className={styles.header}>
      <span className={styles.projectMark} aria-hidden>
        {project.name.trim().charAt(0).toUpperCase() || "?"}
      </span>

      <div className={styles.identity}>
        <div className={styles.titleRow}>
          <h1 className={`${styles.title} ${expanded ? styles.titleWrapped : ""}`} title={project.name}>
            {project.name}
          </h1>
          <span className={styles.slug}>{project.slug}</span>
        </div>

        {!description ? (
          <Link href={ROUTES.projectSettings(projectRef)} className={styles.addDescription}>
            {t("header.addDescription")}
          </Link>
        ) : expanded ? (
          <div className={styles.descriptionExpanded}>
            {descriptionParagraphs(description).map((paragraph, index) => (
              <p key={index} className={styles.description}>
                {paragraph}
              </p>
            ))}
            <button type="button" className={styles.linkButton} onClick={() => setExpanded(false)}>
              {t("header.showLess")}
            </button>
          </div>
        ) : (
          <>
            <p ref={descriptionRef} className={`${styles.description} ${styles.descriptionClamped}`}>
              {description}
            </p>
            {clamped && (
              <button type="button" className={styles.linkButton} onClick={() => setExpanded(true)}>
                {t("header.showMore")}
              </button>
            )}
          </>
        )}

        <span className={styles.meta}>
          {t("header.created", { date: formatCreated(project.createdAt) })}
          {t("header.lastChange", { ago: formatTimeAgo(project.updatedAt) })}
        </span>
      </div>

      <div className={styles.headerActions}>
        <Link href={ROUTES.projectSettings(projectRef)} className={styles.button}>
          <Settings size={12} />
          {t("header.settings")}
        </Link>
        <Link href={ROUTES.projectExport(projectRef)} className={styles.buttonPrimary}>
          <Download size={12} />
          {t("header.export")}
        </Link>
      </div>
    </header>
  );
}
