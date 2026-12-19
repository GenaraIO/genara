"use client";

import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Info, Plus, Trash2, X } from "lucide-react";
import { Checkbox, Tooltip, type SelectOption } from "@/components/ui";
import { useT } from "@/i18n";
import type { Field } from "../../types";
import { countEffectiveRules, EMPTY_RULE_SETS, type RuleSetLookup } from "../../ruleSets";
import FieldTableRow, { type DropEdge } from "./FieldTableRow";
import styles from "./FieldTable.module.scss";

export type DeletedField = { field: Field; index: number };

export type FieldTableProps = {
  fields: Field[];
  typeOptions: SelectOption[];
  errorsByFieldId?: Record<string, Record<string, string>>;
  // The rule count takes in each field's set.
  ruleSets?: RuleSetLookup;
  selectedFieldId: string | null;
  onSelect: (id: string) => void;
  onAdd: (name: string) => string;
  onUpdate: (id: string, patch: Partial<Field>) => void;
  onRemove: (ids: string[]) => void;
  onRestore: (entries: DeletedField[]) => void;
  // toIndex is the field's index once the move is done.
  onMove: (id: string, toIndex: number) => void;
  inheritedSlot?: ReactNode;
  newFieldId?: string | null;
  isEnum?: boolean;
  readOnly?: boolean;
  inheritedCount?: number;
  // Rules the chosen style cannot generate, per field name.
  issueCountByName?: Map<string, number>;
};

// Shift-click ticks every row between the last plain click and this one.
const collectRange = (fields: Field[], fromId: string, toId: string): string[] => {
  const from = fields.findIndex((field) => field.id === fromId);
  const to = fields.findIndex((field) => field.id === toId);
  if (from < 0 || to < 0) return [toId];
  const [start, end] = from < to ? [from, to] : [to, from];
  return fields.slice(start, end + 1).map((field) => field.id);
};

// A drop gap is "before row n"; moving down past yourself frees one slot.
const resolveDropIndex = (fromIndex: number, gap: number) => (gap > fromIndex ? gap - 1 : gap);

const readDropEdge = (index: number, total: number, gap: number | null): DropEdge => {
  if (gap === index) return "before";
  if (gap === total && index === total - 1) return "after";
  return null;
};

export default function FieldTable({
  fields,
  typeOptions,
  errorsByFieldId,
  ruleSets = EMPTY_RULE_SETS,
  selectedFieldId,
  onSelect,
  onAdd,
  onUpdate,
  onRemove,
  onRestore,
  onMove,
  inheritedSlot,
  newFieldId,
  isEnum = false,
  readOnly = false,
  inheritedCount = 0,
  issueCountByName,
}: FieldTableProps) {
  const t = useT("dataTypeFields");
  const addInputRef = useRef<HTMLInputElement>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [deleted, setDeleted] = useState<DeletedField[] | null>(null);
  const [draftName, setDraftName] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropGap, setDropGap] = useState<number | null>(null);
  const focusHandleRef = useRef<string | null>(null);
  const anchorRef = useRef<string | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  const presentIds = new Set(fields.map((field) => field.id));
  const checked = checkedIds.filter((id) => presentIds.has(id));
  const allChecked = fields.length > 0 && checked.length === fields.length;

  // React may re-insert the moved row, which drops the focus off its handle.
  useEffect(() => {
    const id = focusHandleRef.current;
    if (!id) return;
    focusHandleRef.current = null;
    tableRef.current?.querySelector<HTMLElement>(`[data-move-handle="${id}"]`)?.focus();
  }, [fields]);

  const toggleCheck = (id: string, shiftKey: boolean) => {
    const anchor = anchorRef.current;
    if (shiftKey && anchor && presentIds.has(anchor)) {
      const range = collectRange(fields, anchor, id);
      setCheckedIds((current) => [...new Set([...current, ...range])]);
      return;
    }
    anchorRef.current = id;
    setCheckedIds((current) =>
      current.includes(id) ? current.filter((each) => each !== id) : [...current, id],
    );
  };

  const toggleAll = () => setCheckedIds(allChecked ? [] : fields.map((field) => field.id));

  const deleteFields = (ids: string[]) => {
    const entries = fields
      .map((field, index) => ({ field, index }))
      .filter((entry) => ids.includes(entry.field.id));
    if (entries.length === 0) return;
    onRemove(entries.map((entry) => entry.field.id));
    setDeleted(entries);
    setCheckedIds((current) => current.filter((id) => !ids.includes(id)));
  };

  const undoDelete = () => {
    if (deleted) onRestore(deleted);
    setDeleted(null);
  };

  const makeRequired = () => {
    for (const id of checked) onUpdate(id, { isRequired: true });
  };

  const addField = () => {
    const name = draftName.trim();
    if (!name) return;
    const id = onAdd(name);
    setDraftName("");
    onSelect(id);
    addInputRef.current?.focus();
  };

  // Enter is the fast way; the button is there so nobody has to guess it.
  const handleAddKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") setDraftName("");
    if (event.key !== "Enter") return;
    event.preventDefault();
    addField();
  };

  const moveByKey = (id: string, index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    focusHandleRef.current = id;
    onMove(id, target);
  };

  const trackDrag = (index: number) => (event: DragEvent<HTMLDivElement>) => {
    if (!dragId) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const lowerHalf = event.clientY > rect.top + rect.height / 2;
    setDropGap(lowerHalf ? index + 1 : index);
  };

  const endDrag = () => {
    setDragId(null);
    setDropGap(null);
  };

  const drop = () => {
    const from = fields.findIndex((field) => field.id === dragId);
    if (dragId && from >= 0 && dropGap !== null) {
      const to = resolveDropIndex(from, dropGap);
      if (to !== from) onMove(dragId, to);
    }
    endDrag();
  };

  const count = fields.length;
  const showBulk = !readOnly && checked.length > 0;

  return (
    <section className={styles.table} aria-label={t("table.label")}>
      <div className={styles.titleRow}>
        <h3 className={styles.title}>
          {isEnum ? t("table.titleValues") : t("table.title")}
          <span className={styles.titleCount}>
            {inheritedCount > 0
              ? t("table.countWithInherited", { count, inherited: inheritedCount })
              : t("table.count", { count })}
          </span>
        </h3>
        {!readOnly && (
          <span className={styles.hint}>{isEnum ? t("table.hintValues") : t("table.hint")}</span>
        )}
      </div>

      {showBulk && (
        <div role="toolbar" aria-label={t("bulk.label")} className={styles.bar}>
          <span className={styles.barTitle}>{t("bulk.selected", { count: checked.length })}</span>
          <span className={styles.barHint}>{t("bulk.rangeHint")}</span>
          <span className={styles.spacer} />
          {!isEnum && (
            <button type="button" className={styles.barButton} onClick={makeRequired}>
              {t("bulk.makeRequired")}
            </button>
          )}
          <button type="button" className={styles.barDelete} onClick={() => deleteFields(checked)}>
            <Trash2 size={13} aria-hidden />
            {t("bulk.delete", { count: checked.length })}
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t("bulk.clear")}
            onClick={() => setCheckedIds([])}>
            <X size={15} aria-hidden />
          </button>
        </div>
      )}

      {deleted && (
        <div role="status" className={`${styles.bar} ${styles.undoBar}`}>
          <span className={styles.undoTitle}>{t("undo.deleted", { count: deleted.length })}</span>
          <span className={styles.barHint}>{t("undo.detail")}</span>
          <span className={styles.spacer} />
          <button type="button" className={styles.undoButton} onClick={undoDelete}>
            {t("undo.action")}
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={t("undo.dismiss")}
            onClick={() => setDeleted(null)}>
            <X size={15} aria-hidden />
          </button>
        </div>
      )}

      <div className={styles.frame} ref={tableRef}>
        <div className={`${styles.row} ${styles.headRow}`}>
          <span className={styles.checkCell}>
            {!readOnly && fields.length > 0 && (
              <Checkbox>
                <Checkbox.Input
                  checked={allChecked}
                  indeterminate={checked.length > 0 && !allChecked}
                  aria-label={t("table.selectAll")}
                  onChange={toggleAll}
                />
                <Checkbox.Indicator />
              </Checkbox>
            )}
          </span>
          <span className={styles.handleCell} />
          <span>{isEnum ? t("head.value") : t("head.name")}</span>
          {isEnum ? (
            <>
              <span />
              <span />
              <span />
            </>
          ) : (
            <>
              <span>{t("head.type")}</span>
              <span className={styles.flagHead}>
                {t("head.flags")}
                <Tooltip>
                  <Tooltip.Trigger>
                    <button
                      type="button"
                      className={styles.flagInfo}
                      aria-label={t("head.flagsInfo")}>
                      <Info size={12} aria-hidden />
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Content>{t("head.flagsHint")}</Tooltip.Content>
                </Tooltip>
              </span>
              <span>{t("head.rules")}</span>
            </>
          )}
          <span className={styles.menuCell} />
        </div>

        {inheritedSlot}

        {fields.length === 0 && (
          <p className={styles.empty}>{isEnum ? t("table.emptyValues") : t("table.empty")}</p>
        )}

        {fields.map((field, index) => (
          <FieldTableRow
            key={field.id}
            field={field}
            typeOptions={typeOptions}
            errors={errorsByFieldId?.[field.id]}
            ruleCount={countEffectiveRules(field, ruleSets)}
            issueCount={issueCountByName?.get(field.name.trim()) ?? 0}
            checked={checked.includes(field.id)}
            selected={field.id === selectedFieldId}
            autoFocus={field.id === newFieldId}
            isEnum={isEnum}
            readOnly={readOnly}
            dropEdge={dragId ? readDropEdge(index, fields.length, dropGap) : null}
            onCheck={(shiftKey) => toggleCheck(field.id, shiftKey)}
            onSelect={() => onSelect(field.id)}
            onUpdate={(patch) => onUpdate(field.id, patch)}
            onDelete={() => deleteFields([field.id])}
            onMoveKey={(direction) => moveByKey(field.id, index, direction)}
            onDragStart={() => setDragId(field.id)}
            onDragEnd={endDrag}
            onDragOver={trackDrag(index)}
            onDrop={drop}
          />
        ))}

        {!readOnly && (
          <div className={`${styles.row} ${styles.addRow}`}>
            <span className={styles.checkCell} />
            <span className={styles.addIcon}>
              <Plus size={14} aria-hidden />
            </span>
            <input
              ref={addInputRef}
              className={styles.addInput}
              data-add-field=""
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              onKeyDown={handleAddKey}
              aria-label={t("add.label")}
              placeholder={isEnum ? t("add.placeholderValues") : t("add.placeholder")}
            />
            {!isEnum && <span className={styles.addHint}>{t("add.defaultType")}</span>}
            <button
              type="button"
              className={`secondary-button small-button ${styles.addButton}`}
              disabled={!draftName.trim()}
              onClick={addField}>
              <Plus size={13} aria-hidden />
              {isEnum ? t("add.buttonValues") : t("add.button")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
