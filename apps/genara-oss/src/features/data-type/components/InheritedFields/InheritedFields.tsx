"use client";

import { useId, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronRight, Lock } from "lucide-react";
import { ContextMenu, Switch, type SelectOption } from "@/components/ui";
import { useT, type Translate } from "@/i18n";
import type { InheritanceView, InheritedFieldRow } from "../../inheritance";
import type { PrefilledField } from "../../types";
import { countEffectiveRules, EMPTY_RULE_SETS, type RuleSetLookup } from "../../ruleSets";
import styles from "./InheritedFields.module.scss";

type InheritedFieldsProps = {
  view: InheritanceView;
  typeName: string;
  /** A base opens in a new tab, so the form here keeps its unsaved state. */
  buildTypeHref?: (dataTypeId: string) => string;
  onOverride: (field: PrefilledField) => void;
  disabled?: boolean;
  // Shows a type's label ("String") instead of its stored value ("string"); the value is the fallback.
  typeOptions?: SelectOption[];
  // The rule count takes in each field's set.
  ruleSets?: RuleSetLookup;
};

// Long names cut the link text short; the full name stays in the accessible label.
const LONG_NAME = 24;

type RowContext = {
  view: InheritanceView;
  typeName: string;
  disabled: boolean;
  readTypeLabel: (type: string) => string;
  readBaseName: (id: string) => string;
  onOverride: (field: PrefilledField) => void;
  ruleSets: RuleSetLookup;
};

// The definition that lost to the row's winner, kept in the view as a not-used row.
function findLoser(view: InheritanceView, row: InheritedFieldRow): PrefilledField | undefined {
  if (!row.conflict) return undefined;
  const { otherTypeName, otherType } = row.conflict;
  const loser = view.groups
    .flatMap((group) => group.rows)
    .find(
      (other) =>
        other.status === "notUsed" &&
        other.field.name === row.field.name &&
        other.declaredInName === otherTypeName,
    );
  return loser?.field ?? { ...row.field, type: otherType };
}

function ResolveMenu({ row, context }: { row: InheritedFieldRow; context: RowContext }) {
  const t = useT("dataTypeBases");
  const loser = findLoser(context.view, row);
  return (
    <ContextMenu>
      <ContextMenu.Trigger trigger="click" align="end">
        <button
          type="button"
          className={styles.resolve}
          aria-haspopup="menu"
          aria-label={t("inherited.resolveLabel", { field: row.field.name })}>
          {t("inherited.resolve")}
        </button>
      </ContextMenu.Trigger>
      <ContextMenu.Content>
        {loser && (
          <ContextMenu.Item onClick={() => context.onOverride(loser)}>
            {t("inherited.resolveUse", {
              fieldType: context.readTypeLabel(loser.type),
              type: row.conflict!.otherTypeName,
            })}
          </ContextMenu.Item>
        )}
        <ContextMenu.Item onClick={() => context.onOverride(row.field)}>
          {t("inherited.resolveOverride", { typeName: context.typeName })}
        </ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu>
  );
}

function explainNotUsed(
  row: InheritedFieldRow,
  context: RowContext,
  t: Translate<"dataTypeBases">,
) {
  const winner = context.view.groups
    .flatMap((group) => group.rows)
    .find((other) => other.status === "used" && other.field.name === row.field.name);
  return winner
    ? t("inherited.notUsedByBase", {
        winner: context.readBaseName(winner.via),
        field: row.field.name,
      })
    : t("inherited.notUsedByOwn", { typeName: context.typeName, field: row.field.name });
}

function InheritedRow({ row, context }: { row: InheritedFieldRow; context: RowContext }) {
  const t = useT("dataTypeBases");
  const tFields = useT("dataTypeFields");
  const { field, conflict } = row;
  const notUsed = row.status === "notUsed";
  const rules = countEffectiveRules(field, context.ruleSets);
  const rowClass = `${styles.row} ${conflict ? styles.rowConflict : ""} ${notUsed ? styles.rowNotUsed : ""}`;

  return (
    <div className={rowClass} title={notUsed ? explainNotUsed(row, context, t) : undefined}>
      <span className={styles.spareStart} />
      <span className={styles.lock} title={t("inherited.locked", { name: row.declaredInName })}>
        <Lock size={12} aria-hidden />
      </span>
      <span className={styles.nameCell}>
        <span className={styles.name} title={field.name}>
          {field.name}
        </span>
        {conflict && (
          <span className={styles.conflictText}>
            {t("inherited.conflict", {
              other: conflict.otherTypeName,
              otherType: context.readTypeLabel(conflict.otherType),
              winner: conflict.winnerName,
              type: context.readTypeLabel(field.type),
            })}
          </span>
        )}
      </span>
      <span className={styles.typeCell}>
        <span className={styles.typeChip} title={context.readTypeLabel(field.type)}>
          {context.readTypeLabel(field.type)}
          {field.isArray && "[]"}
        </span>
      </span>
      <span className={styles.flags}>
        {!notUsed && (
          <>
            <Switch
              variant="chip"
              label={tFields("row.requiredShort")}
              aria-label={tFields("row.required")}
              checked={field.isRequired}
              disabled
              readOnly
            />
            <Switch
              variant="chip"
              label={tFields("row.nullableShort")}
              aria-label={tFields("row.nullable")}
              checked={field.isNullable === true}
              disabled
              readOnly
            />
            <Switch
              variant="chip"
              label={tFields("row.arrayShort")}
              aria-label={tFields("row.array")}
              checked={field.isArray}
              disabled
              readOnly
            />
          </>
        )}
      </span>
      <span className={styles.rules}>
        {notUsed && <span className={styles.notUsed}>{t("inherited.notUsed")}</span>}
        {!notUsed && conflict && !context.disabled && <ResolveMenu row={row} context={context} />}
        {!notUsed && !conflict && rules > 0 && t("inherited.rules", { count: rules })}
      </span>
      <span className={styles.spareEnd} />
    </div>
  );
}

export default function InheritedFields({
  view,
  typeName,
  buildTypeHref,
  onOverride,
  disabled = false,
  typeOptions = [],
  ruleSets = EMPTY_RULE_SETS,
}: InheritedFieldsProps) {
  const t = useT("dataTypeBases");
  const [open, setOpen] = useState(false);
  const bodyId = useId();

  if (view.countsByBase.length === 0) return null;

  const context: RowContext = {
    view,
    typeName,
    disabled,
    onOverride,
    ruleSets,
    readTypeLabel: (type) => typeOptions.find((option) => option.value === type)?.label ?? type,
    readBaseName: (id) => view.countsByBase.find((base) => base.dataTypeId === id)?.name ?? id,
  };
  const fields = t("inherited.fieldCount", { count: view.usedFields.length });
  const names = view.countsByBase.map((base) => base.name).join(", ");
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <div className={styles.root}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}>
        <Chevron size={12} aria-hidden className={styles.chevron} />
        <span className={styles.title}>{t("inherited.title")}</span>
        <span className={`${styles.summary} ${styles.wide}`}>
          {t("inherited.summary", {
            fields,
            bases: t("inherited.baseCount", { count: view.countsByBase.length }),
          })}
        </span>
        <span className={`${styles.summary} ${styles.narrow}`} title={names}>
          {t("inherited.summary", { fields, bases: names })}
        </span>
        {!open && (
          <span className={`${styles.chips} ${styles.wide}`}>
            {view.countsByBase.map((base) => (
              <span key={base.dataTypeId} className={styles.chip} title={base.name}>
                {t("inherited.chip", { name: base.name, count: base.count })}
              </span>
            ))}
          </span>
        )}
        <span className={styles.spacer} />
        {view.conflictCount > 0 && (
          <span className={styles.conflictPill}>
            {t("inherited.conflicts", { count: view.conflictCount })}
          </span>
        )}
      </button>
      {open && (
        <div id={bodyId}>
          {view.groups.map((group) => (
            <div key={group.dataTypeId} role="group" aria-label={group.name}>
              <div className={styles.groupHead}>
                <span className={styles.from}>
                  {t.rich(
                    "inherited.from",
                    {
                      name: (chunks) => (
                        <span className={styles.groupName} title={group.name}>
                          {chunks}
                        </span>
                      ),
                    },
                    { name: group.name },
                  )}
                </span>
                <span className={styles.spacer} />
                {buildTypeHref && (
                  <a
                    href={buildTypeHref(group.dataTypeId)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.openLink}
                    aria-label={t("newTab", { label: t("inherited.open", { name: group.name }) })}>
                    {group.name.length > LONG_NAME
                      ? t("inherited.openType")
                      : t("inherited.open", { name: group.name })}
                    <ArrowUpRight size={12} aria-hidden />
                  </a>
                )}
              </div>
              {group.rows.map((row) => (
                <InheritedRow
                  key={`${row.declaredIn}:${row.field.name}:${row.status}`}
                  row={row}
                  context={context}
                />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
