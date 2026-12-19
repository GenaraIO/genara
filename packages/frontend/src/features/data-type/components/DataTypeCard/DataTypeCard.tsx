"use client";

import { useState } from "react";
import { MoreHorizontal, Trash2, Pencil } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./DataTypeCard.module.scss";
import type { DataTypeResponseField } from "@core/schemas/data-type";

export type DataTypeCardStatus = "draft" | "unsaved";

export interface DataTypeCardData {
  name: string;
  description?: string | null;
  fields: DataTypeResponseField[];
}

interface DataTypeCardProps {
  dataType: DataTypeCardData;
  usedBy?: string[];
  status?: DataTypeCardStatus;
  onClick?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

const STATUS_KEY = { draft: "status.draft", unsaved: "status.unsavedChanges" } as const;

export default function DataTypeCard({
  dataType,
  usedBy = [],
  status,
  onClick,
  onEdit,
  onDelete,
}: DataTypeCardProps) {
  const t = useT("dataType");
  const [menuOpen, setMenuOpen] = useState(false);

  const fields = Array.isArray(dataType.fields) ? dataType.fields : [];
  const fieldCount = fields.length;
  const isDraftOnly = status === "draft";

  return (
    <div className={`${styles.card} ${isDraftOnly ? styles.cardDraft : ""}`} onClick={onClick}>
      <div className={styles.header}>
        <span className={styles.name}>{dataType.name}</span>
        {status && <span className={styles.statusBadge}>{t(STATUS_KEY[status])}</span>}
        <span className={styles.fieldCount}>
          {t("fields", { count: fieldCount })}
        </span>
        <div className={styles.menuWrapper} onClick={(e) => e.stopPropagation()}>
          <button
            className={styles.menuButton}
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={t("options")}>
            <MoreHorizontal size={15} />
          </button>
          {menuOpen && (
            <>
              <div className={styles.menuBackdrop} onClick={() => setMenuOpen(false)} />
              <div className={styles.menuDropdown}>
                <button
                  className={styles.menuItem}
                  onClick={() => {
                    setMenuOpen(false);
                    onEdit?.();
                  }}>
                  <Pencil size={13} />
                  {isDraftOnly ? t("continue") : t("edit")}
                </button>
                <button
                  className={`${styles.menuItem} ${styles.menuItemDanger}`}
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete?.();
                  }}>
                  <Trash2 size={13} />
                  {isDraftOnly ? t("discardDraft") : t("delete")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {dataType.description && <span className={styles.description}>{dataType.description}</span>}

      <hr className={styles.divider} />

      <div className={styles.fieldsArea}>
        {fieldCount === 0 ? (
          <div className={styles.emptyFields}>{t("card.noFields")}</div>
        ) : (
          <div className={styles.fieldList}>
            {fields.slice(0, 4).map((field, i) => (
              <div key={i} className={styles.fieldRow}>
                <code className={styles.fieldName}>{field.name}</code>
                {field.isRequired && <span className={styles.fieldRequired}>*</span>}
                <code
                  className={`${styles.fieldType} ${field.isReference ? styles.fieldTypeRef : ""}`}>
                  {field.type}
                  {field.isArray && "[]"}
                </code>
                {field.isReference && <span className={styles.refBadge}>{t("card.ref")}</span>}
              </div>
            ))}
            {fieldCount > 4 && <div className={styles.moreFields}>{t("card.more", { count: fieldCount - 4 })}</div>}
          </div>
        )}
      </div>

      <hr className={styles.divider} />

      <div className={styles.usedBySection}>
        {isDraftOnly ? (
          <span className={styles.notReferenced}>{t("card.notCreated")}</span>
        ) : (
          <>
            <span className={styles.usedByLabel}>{t("card.usedBy")}</span>
            {usedBy.length === 0 ? (
              <span className={styles.notReferenced}>{t("card.notReferenced")}</span>
            ) : (
              usedBy.map((name) => (
                <span key={name} className={styles.usedByChip}>
                  {name}
                </span>
              ))
            )}
          </>
        )}
      </div>
    </div>
  );
}
