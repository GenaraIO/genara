"use client";

import { TriangleAlert } from "lucide-react";
import type { DeclarationNotice as Notice } from "@genara-io/plugin-sdk/declaration";
import { useT } from "@/i18n";
import styles from "./ConstraintNotice.module.scss";

const MAX_NOTICES = 4;

interface DeclarationNoticeProps {
  notices: Notice[];
  styleLabel: string;
  onShowField: (name: string) => void;
  /** A strip across the dialog instead of a box in the field list. */
  flat?: boolean;
}

const pickField = (notice: Notice): string => (notice.kind === "name-collision" ? notice.fields[0]! : notice.field);

/** Says which fields the chosen style writes other than the spec: clashing names, renames, null it cannot say, fallbacks. */
export default function DeclarationNotice({ notices, styleLabel, onShowField, flat = false }: DeclarationNoticeProps) {
  const t = useT("dataType");
  if (notices.length === 0) return null;

  const describe = (notice: Notice): string => {
    switch (notice.kind) {
      case "name-collision":
        return t("declarationNotice.collision", { fields: notice.fields.join(", "), name: notice.name });
      case "renamed":
        return t("declarationNotice.renamed", { field: notice.field, name: notice.name });
      case "nullable-unsupported":
        return t("declarationNotice.nullable", { field: notice.field, style: styleLabel });
      case "type-fallback":
        return t("declarationNotice.fallback", { field: notice.field, type: notice.type, base: notice.base });
    }
  };
  const shown = notices.slice(0, MAX_NOTICES);
  const hidden = notices.length - shown.length;

  return (
    <div className={`${styles.notice} ${flat ? styles.flat : ""}`.trim()} role="status">
      <TriangleAlert size={16} className={styles.icon} aria-hidden />
      <div className={styles.text}>
        <p className={styles.title}>{t("declarationNotice.title", { count: notices.length, style: styleLabel })}</p>
        {shown.map((notice) => (
          <p key={`${notice.kind}:${pickField(notice)}`} className={styles.detail}>
            {describe(notice)}
          </p>
        ))}
        <div className={styles.actions}>
          {shown.map((notice) => {
            const name = pickField(notice);
            return (
              <button
                key={`${notice.kind}:${name}`}
                type="button"
                className={styles.field}
                title={name}
                aria-label={t("constraintNotice.showField", { name })}
                onClick={() => onShowField(name)}>
                {name}
              </button>
            );
          })}
          {hidden > 0 && <span className={styles.more}>{t("constraintNotice.more", { count: hidden })}</span>}
        </div>
      </div>
    </div>
  );
}
