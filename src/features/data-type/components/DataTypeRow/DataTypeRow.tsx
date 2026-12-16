"use client";

import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { ContextMenu } from "@/components/ui";
import { useT } from "@/i18n";
import styles from "./DataTypeRow.module.scss";
import type { DataTypeCardData, DataTypeCardStatus } from "../DataTypeCard/DataTypeCard";

interface DataTypeRowProps {
  dataType: DataTypeCardData & { declarationStyle?: string };
  usedBy?: string[];
  status?: DataTypeCardStatus;
  onClick?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}

export function DataTypeRowHeader() {
  const t = useT("dataType");
  return (
    <div className={styles.header}>
      <span>{t("row.name")}</span>
      <span className={styles.headerStyleCell}>{t("row.style")}</span>
      <span>{t("row.fields")}</span>
      <span className={styles.headerUsedByCell}>{t("row.usedBy")}</span>
      <span />
    </div>
  );
}

export default function DataTypeRow({
  dataType,
  usedBy = [],
  status,
  onClick,
  onEdit,
  onDelete,
}: DataTypeRowProps) {
  const t = useT("dataType");
  const fields = Array.isArray(dataType.fields) ? dataType.fields : [];
  const isDraftOnly = status === "draft";

  return (
    <div className={styles.row} onClick={onClick}>
      <div className={styles.nameCell}>
        <span className={styles.name}>{dataType.name}</span>
        {status && <span className={styles.statusBadge}>{t(`status.${status}`)}</span>}
      </div>

      <span className={styles.styleCell}>{dataType.declarationStyle ?? "interface"}</span>

      <span className={styles.fieldsCell}>
        {fields.length === 0 ? (
          <span className={styles.muted}>{t("row.none")}</span>
        ) : (
          fields
            .slice(0, 5)
            .map((field) => `${field.name}${field.isArray ? "[]" : ""}`)
            .join(", ") + (fields.length > 5 ? ` +${fields.length - 5}` : "")
        )}
      </span>

      <span className={styles.usedByCell}>
        {isDraftOnly ? (
          <span className={styles.muted}>{t("row.notCreated")}</span>
        ) : usedBy.length === 0 ? (
          <span className={styles.muted}>—</span>
        ) : (
          usedBy.join(", ")
        )}
      </span>

      <div className={styles.actionsCell} onClick={(e) => e.stopPropagation()}>
        <ContextMenu>
          <ContextMenu.Trigger trigger="click" align="end">
            <button className={styles.menuButton} aria-label={t("options")}>
              <MoreHorizontal size={15} />
            </button>
          </ContextMenu.Trigger>
          <ContextMenu.Content>
            <ContextMenu.Item icon={<Pencil size={13} />} onClick={onEdit}>
              {isDraftOnly ? t("continue") : t("edit")}
            </ContextMenu.Item>
            <ContextMenu.DestructiveItem icon={<Trash2 size={13} />} onClick={onDelete}>
              {isDraftOnly ? t("discardDraft") : t("delete")}
            </ContextMenu.DestructiveItem>
          </ContextMenu.Content>
        </ContextMenu>
      </div>
    </div>
  );
}
