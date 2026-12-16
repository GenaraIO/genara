"use client";

import Link from "next/link";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import { useT } from "@/i18n";
import type { ConstraintIssue } from "./dataTypePreview";
import type { StylePlugin } from "./useStylePlugin";
import styles from "./ConstraintNotice.module.scss";

const MAX_FIELD_BUTTONS = 4;

interface ConstraintNoticeProps {
  issues: Map<string, ConstraintIssue[]>;
  styleLabel: string;
  pluginsHref?: string;
  /** The plugin behind a plugin style; absent for a built-in one. */
  plugin?: StylePlugin;
  onShowField: (name: string) => void;
  /** A strip across the dialog instead of a box in the field list. */
  flat?: boolean;
}

// Opens in a new tab: the dialog may hold unsaved edits.
function NoticeLink({ href, label }: { href: string; label: string }) {
  const t = useT("dataType");
  return (
    <Link
      href={href}
      target="_blank"
      rel="noopener"
      className={styles.link}
      title={t("constraintNotice.newTab", { label })}>
      {label}
      <ArrowUpRight size={13} aria-hidden />
    </Link>
  );
}

/** Says above the fields which rules the chosen style leaves out, and where a style that can comes from. */
export default function ConstraintNotice({
  issues,
  styleLabel,
  pluginsHref,
  plugin,
  onShowField,
  flat = false,
}: ConstraintNoticeProps) {
  const t = useT("dataType");
  const entries = [...issues.entries()].filter(([, skipped]) => skipped.length > 0);
  if (entries.length === 0) return null;

  const count = entries.reduce((sum, [, skipped]) => sum + skipped.length, 0);
  // A pattern no language runs alike stays out under every style; only another style helps the rest.
  const unsupported = entries.some(([, skipped]) =>
    skipped.some((issue) => issue.reason === "unsupported" && !issue.pattern),
  );
  const fixed = entries.reduce((sum, [, skipped]) => sum + skipped.filter((issue) => issue.update).length, 0);
  const shown = entries.slice(0, MAX_FIELD_BUTTONS);
  const hidden = entries.length - shown.length;
  const update = plugin?.update;
  let detail = unsupported ? t("constraintNotice.unsupported") : t("constraintNotice.other");
  if (update && fixed > 0) detail = t("constraintNotice.updateFixes", { count: fixed, ...update });

  return (
    <div className={`${styles.notice} ${flat ? styles.flat : ""}`.trim()} role="status">
      <TriangleAlert size={16} className={styles.icon} aria-hidden />
      <div className={styles.text}>
        <p className={styles.title}>{t("constraintNotice.title", { count, style: styleLabel })}</p>
        <p className={styles.detail}>{detail}</p>
        <div className={styles.actions}>
          {shown.map(([name]) => (
            <button
              key={name}
              type="button"
              className={styles.field}
              title={name}
              aria-label={t("constraintNotice.showField", { name })}
              onClick={() => onShowField(name)}>
              {name}
            </button>
          ))}
          {hidden > 0 && (
            <span className={styles.more}>{t("constraintNotice.more", { count: hidden })}</span>
          )}
          {unsupported && plugin?.href && (
            <NoticeLink
              href={plugin.href}
              label={
                update
                  ? t("constraintNotice.updatePlugin", { name: plugin.name, ...update })
                  : t("constraintNotice.openPlugin", { name: plugin.name })
              }
            />
          )}
          {unsupported && pluginsHref && (
            <NoticeLink href={pluginsHref} label={t("constraintNotice.findPlugins")} />
          )}
        </div>
      </div>
    </div>
  );
}
