"use client";

import { CornerDownRight, Plus } from "lucide-react";
import { translate, useT } from "@/i18n";
import type { CollectionField } from "@core/schemas/collection";
import type { EnumResponse } from "@core/schemas/enum";
import { findTarget, flattenFields, hasChildren, targetLabel, typeLabel, type ReferenceContext } from "../../model";
import styles from "./CollectionEditor.module.scss";

type Props = {
  databaseId: string;
  fields: CollectionField[];
  timestamps: boolean;
  selected: string | null;
  context: ReferenceContext;
  enums: EnumResponse[];
  onOpen: (path: string[]) => void;
  onAddInside: (path: string[]) => void;
};

function enumNote(field: CollectionField, enums: EnumResponse[]): string {
  if (field.enumId === undefined) return "";
  const name = enums.find((each) => each.id === field.enumId)?.name ?? translate("collection", "field.enumUnknown");
  return field.enumValues?.length ? `${name} (${field.enumValues.join(", ")})` : name;
}

function noteOf(field: CollectionField, databaseId: string, context: ReferenceContext, enums: EnumResponse[]): string {
  const target = field.reference && findTarget(field.reference, context);
  if (target) {
    const logical = target.databaseId === databaseId ? "" : translate("collection", "table.logical");
    return `→ ${targetLabel(target, databaseId, context.databases)}${logical}`;
  }
  const parts = [
    field.enum?.length ? field.enum.join(", ") : "",
    enumNote(field, enums),
    hasChildren(field) ? translate("collection", "table.embedded") : "",
    field.max ? translate("collection", "table.max", { value: field.max }) : "",
    field.default ? translate("collection", "table.default", { value: field.default }) : "",
    field.unique ? translate("collection", "table.unique") : "",
  ];
  return parts.filter(Boolean).join(" · ");
}

export default function FieldTable({ databaseId, fields, timestamps, selected, context, enums, onOpen, onAddInside }: Props) {
  const t = useT("collection");
  return (
    <div className={styles.table} role="table" aria-label={t("table.fields")}>
      <div className={styles.headRow} role="row">
        <span role="columnheader">{t("table.field")}</span>
        <span role="columnheader">{t("table.bson")}</span>
        <span role="columnheader">{t("table.required")}</span>
        <span role="columnheader">{t("table.note")}</span>
        <span role="columnheader" aria-label={t("table.actions")} />
      </div>
      <div className={styles.fixedRow} role="row">
        <span role="cell" className={styles.fieldName}>
          _id
        </span>
        <span role="cell" className={styles.type}>
          objectId
        </span>
        <span role="cell">{t("table.yes")}</span>
        <span role="cell" className={styles.note}>
          {t("table.generated")}
        </span>
        <span role="cell" />
      </div>
      {flattenFields(fields).map(({ path, depth, field }) => {
        const key = path.join(".");
        return (
          <div key={key} className={key === selected ? styles.rowActive : styles.row} role="row" onClick={() => onOpen(path)}>
            <span role="cell" className={styles.fieldName} style={{ paddingLeft: `${12 + depth * 20}px` }}>
              {depth > 0 && <CornerDownRight size={12} className={styles.elbow} aria-hidden="true" />}
              <button type="button" className={styles.linkButton} onClick={() => onOpen(path)}>
                {field.name}
              </button>
            </span>
            <span role="cell" className={styles.type}>
              {typeLabel(field)}
            </span>
            <span role="cell" className={field.optional ? styles.optional : undefined}>
              {field.optional ? t("table.no") : t("table.yes")}
            </span>
            <span role="cell" className={styles.note} title={noteOf(field, databaseId, context, enums) || undefined}>
              {noteOf(field, databaseId, context, enums)}
            </span>
            <span role="cell" className={styles.actionCell} onClick={(e) => e.stopPropagation()}>
              {hasChildren(field) && (
                <button type="button" className={styles.iconButton} aria-label={t("table.addInside", { path: key })} onClick={() => onAddInside(path)}>
                  <Plus size={13} />
                </button>
              )}
            </span>
          </div>
        );
      })}
      {timestamps && (
        <div className={styles.fixedRow} role="row">
          <span role="cell" className={styles.fieldName}>
            createdAt · updatedAt
          </span>
          <span role="cell" className={styles.type}>
            date
          </span>
          <span role="cell">{t("table.yes")}</span>
          <span role="cell" className={styles.note}>
            {t("table.timestamps")}
          </span>
          <span role="cell" />
        </div>
      )}
    </div>
  );
}
