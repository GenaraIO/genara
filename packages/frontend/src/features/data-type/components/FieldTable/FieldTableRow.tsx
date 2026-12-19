"use client";

import type { DragEvent, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { ChevronRight, GripVertical, MoreHorizontal, Trash2, TriangleAlert } from "lucide-react";
import {
  Checkbox,
  ContextMenu,
  Select,
  Switch,
  Textbox,
  Tooltip,
  type SelectOption,
} from "@/components/ui";
import { useT } from "@/i18n";
import { dataTypeFieldSchema } from "@core/schemas/data-type";
import { fieldLimits } from "@/utils/validation";
import type { Field } from "../../types";
import styles from "./FieldTable.module.scss";

// The value flags of a field, in table order: chip label, accessible name and tooltip.
const FLAGS = [
  { key: "isRequired", label: "row.requiredShort", name: "row.required", hint: "row.requiredHint" },
  { key: "isNullable", label: "row.nullableShort", name: "row.nullable", hint: "row.nullableHint" },
  { key: "isArray", label: "row.arrayShort", name: "row.array", hint: "row.arrayHint" },
] as const;

const wrapIssueTooltip = (trigger: ReactNode, message: string | undefined): ReactNode =>
  message === undefined ? (
    trigger
  ) : (
    <Tooltip>
      <Tooltip.Trigger>{trigger}</Tooltip.Trigger>
      <Tooltip.Content>{message}</Tooltip.Content>
    </Tooltip>
  );

// The rows sit outside a Textbox.Root, so each counter is handed its value directly.
const LIMITS = fieldLimits(dataTypeFieldSchema.shape);

export type DropEdge = "before" | "after" | null;

type FieldTableRowProps = {
  field: Field;
  typeOptions: SelectOption[];
  errors?: Record<string, string>;
  ruleCount: number;
  issueCount: number;
  checked: boolean;
  selected: boolean;
  autoFocus: boolean;
  isEnum: boolean;
  readOnly: boolean;
  dropEdge: DropEdge;
  onCheck: (shiftKey: boolean) => void;
  onSelect: () => void;
  onUpdate: (patch: Partial<Field>) => void;
  onDelete: () => void;
  onMoveKey: (direction: -1 | 1) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: () => void;
};

// Checkbox, handle and menu act on the row without making it the panel's field.
const isRowControl = (target: EventTarget) =>
  target instanceof Element && target.closest("[data-row-control]") !== null;

export default function FieldTableRow({
  field,
  typeOptions,
  errors,
  ruleCount,
  issueCount,
  checked,
  selected,
  autoFocus,
  isEnum,
  readOnly,
  dropEdge,
  onCheck,
  onSelect,
  onUpdate,
  onDelete,
  onMoveKey,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}: FieldTableRowProps) {
  const t = useT("dataTypeFields");
  const label = field.name.trim() || t("row.unnamed");

  const select = (target: EventTarget) => {
    if (!selected && !isRowControl(target)) onSelect();
  };

  const handleMoveKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    onMoveKey(event.key === "ArrowUp" ? -1 : 1);
  };

  const handleDragStart = (event: DragEvent<HTMLButtonElement>) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", field.id);
    onDragStart();
  };

  const className = [
    styles.row,
    styles.rowClickable,
    selected ? styles.rowSelected : "",
    checked ? styles.rowChecked : "",
    dropEdge === "before" ? styles.dropBefore : "",
    dropEdge === "after" ? styles.dropAfter : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={className}
      data-field-id={field.id}
      data-selected={selected || undefined}
      onClick={(event: MouseEvent) => select(event.target)}
      onFocus={(event) => select(event.target)}
      onDragOver={onDragOver}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}>
      <span className={styles.checkCell} data-row-control>
        {!readOnly && (
          <Checkbox>
            <Checkbox.Input
              checked={checked}
              aria-label={t("row.select", { name: label })}
              onClick={(event) => onCheck(event.shiftKey)}
              onChange={() => undefined}
            />
            <Checkbox.Indicator />
          </Checkbox>
        )}
      </span>

      <span className={styles.handleCell} data-row-control>
        {!readOnly && (
          <button
            type="button"
            className={styles.handle}
            draggable
            data-move-handle={field.id}
            aria-label={t("row.move", { name: label })}
            title={t("row.moveHint")}
            onKeyDown={handleMoveKey}
            onDragStart={handleDragStart}
            onDragEnd={onDragEnd}>
            <GripVertical size={14} aria-hidden />
          </button>
        )}
      </span>

      <span className={styles.nameCell}>
        <Textbox.InputWrapper className={styles.nameInput} hasError={!!errors?.name}>
          <Textbox.Input
            value={field.name}
            onChange={(event) => onUpdate({ name: event.target.value })}
            aria-label={isEnum ? t("row.value") : t("row.name")}
            placeholder={isEnum ? t("row.valuePlaceholder") : t("row.namePlaceholder")}
            aria-invalid={!!errors?.name}
            autoFocus={autoFocus}
            disabled={readOnly}
          />
        </Textbox.InputWrapper>
        <Textbox.Counter limit={LIMITS.name} value={field.name} />
        {errors?.name && <Textbox.Error className={styles.error}>{errors.name}</Textbox.Error>}
        <input
          className={styles.descriptionInput}
          value={field.description ?? ""}
          onChange={(event) => onUpdate({ description: event.target.value })}
          placeholder={readOnly ? undefined : t("row.descriptionPlaceholder")}
          aria-label={t("row.description", { name: label })}
          aria-invalid={!!errors?.description}
          disabled={readOnly}
        />
        <Textbox.Counter limit={LIMITS.description} value={field.description ?? ""} />
        {errors?.description && (
          <Textbox.Error className={styles.error}>{errors.description}</Textbox.Error>
        )}
        {errors?.type && <Textbox.Error className={styles.error}>{errors.type}</Textbox.Error>}
        {errors?.constraints && (
          <Textbox.Error className={styles.error}>{errors.constraints}</Textbox.Error>
        )}
      </span>

      {isEnum ? (
        <>
          <span />
          <span />
          <span />
        </>
      ) : (
        <>
          <span className={styles.typeCell}>
            <Select.Input
              id={`dt-field-type-${field.id}`}
              ariaLabel={t("row.type")}
              value={field.type}
              onValueChange={(value) => onUpdate({ type: value })}
              options={typeOptions}
              placeholder={t("row.selectType")}
              hasError={!!errors?.type}
              disabled={readOnly}
              className={styles.typeSelect}>
              <Select.Search placeholder={t("row.searchTypes")}>
                <Select.Counter />
              </Select.Search>
              <Select.Options />
            </Select.Input>
          </span>

          <span className={styles.flagCell}>
            {FLAGS.map(({ key, label, name, hint }) => (
              <Tooltip key={key}>
                <Tooltip.Trigger>
                  <Switch
                    variant="chip"
                    role="switch"
                    label={t(label)}
                    aria-label={t(name)}
                    checked={field[key] === true}
                    onChange={(event) => onUpdate({ [key]: event.target.checked })}
                    disabled={readOnly}
                  />
                </Tooltip.Trigger>
                <Tooltip.Content>{t(hint)}</Tooltip.Content>
              </Tooltip>
            ))}
          </span>

          <span className={styles.rulesCell}>
            {wrapIssueTooltip(
              <button
                type="button"
                className={[
                  styles.rulesButton,
                  ruleCount > 0 ? styles.rulesButtonActive : "",
                  issueCount > 0 ? styles.rulesButtonIssue : "",
                ].join(" ")}
                aria-label={
                  issueCount > 0
                    ? `${t("row.openRules", { name: label })}. ${t("row.notGenerated", { count: issueCount })}`
                    : t("row.openRules", { name: label })
                }
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect();
                }}>
                <span>
                  {ruleCount > 0 ? t("row.rules", { count: ruleCount }) : t("row.noRules")}
                </span>
                {issueCount > 0 ? (
                  <TriangleAlert size={12} className={styles.issueIcon} aria-hidden />
                ) : (
                  <ChevronRight size={12} aria-hidden />
                )}
              </button>,
              issueCount > 0 ? t("row.notGenerated", { count: issueCount }) : undefined,
            )}
          </span>
        </>
      )}

      <span className={styles.menuCell} data-row-control>
        {!readOnly && (
          <ContextMenu>
            <ContextMenu.Trigger trigger="click" align="end">
              <button
                type="button"
                className={styles.menuButton}
                aria-label={t("row.more", { name: label })}>
                <MoreHorizontal size={15} aria-hidden />
              </button>
            </ContextMenu.Trigger>
            <ContextMenu.Content>
              <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={onDelete}>
                {t("row.delete")}
              </ContextMenu.DestructiveItem>
            </ContextMenu.Content>
          </ContextMenu>
        )}
      </span>
    </div>
  );
}
