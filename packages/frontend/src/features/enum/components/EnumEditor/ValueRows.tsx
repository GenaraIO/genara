"use client";

import { useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ArrowDown, ArrowUp, GripVertical, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { ContextMenu, Textbox, Tooltip } from "@/components/ui";
import { useT } from "@/i18n";
import type { EnumKind } from "@core/schemas/enum";
import type { EnumDraftMember } from "../../model";
import { parsePastedValues, type PastedMember } from "../../paste";
import styles from "./ValueRows.module.scss";

type Props = {
  kind: EnumKind;
  members: EnumDraftMember[];
  onChange: (members: EnumDraftMember[]) => void;
  onAdd: (members: PastedMember[]) => void;
};

// A paste with a line break or a comma is a list, anything else is one value being typed.
const isList = (text: string) => text.includes("\n") || text.includes(",");

const move = (members: EnumDraftMember[], from: number, to: number) => {
  const next = [...members];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

/** The values of an enum as editable rows: stored value, label, description; drag or menu to reorder. */
export default function ValueRows({ kind, members, onChange, onAdd }: Props) {
  const t = useT("enum");
  const [entry, setEntry] = useState("");
  const [armed, setArmed] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const patch = (key: string, change: Partial<EnumDraftMember>) =>
    onChange(members.map((member) => (member.key === key ? { ...member, ...change } : member)));

  const addFrom = (text: string) => {
    const parsed = parsePastedValues(
      text,
      kind,
      members.map((member) => member.value.trim()),
    );
    if (parsed.length > 0) onAdd(parsed);
    setEntry("");
  };

  const onEntryKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    addFrom(entry);
  };

  const onEntryPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    if (!isList(text)) return;
    event.preventDefault();
    addFrom(text);
  };

  const dragOver = (key: string) => {
    if (!dragging || dragging === key) return;
    const from = members.findIndex((member) => member.key === dragging);
    const to = members.findIndex((member) => member.key === key);
    onChange(move(members, from, to));
  };

  return (
    <div className={styles.frame}>
      <div className={`${styles.row} ${styles.head}`} aria-hidden="true">
        <span />
        <span>{t("editor.col.value")}</span>
        <span>{t("editor.col.label")}</span>
        <span className={styles.descriptionCell}>{t("editor.col.description")}</span>
        <span />
      </div>
      {members.map((member, index) => (
        <div
          key={member.key}
          className={`${styles.row} ${dragging === member.key ? styles.dragging : ""}`}
          draggable={armed === member.key}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            setDragging(member.key);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            dragOver(member.key);
          }}
          onDragEnd={() => {
            setDragging(null);
            setArmed(null);
          }}>
          <Tooltip>
            <Tooltip.Trigger>
              <span
                className={styles.grip}
                aria-hidden="true"
                onPointerDown={() => setArmed(member.key)}
                onPointerUp={() => setArmed(null)}>
                <GripVertical size={14} />
              </span>
            </Tooltip.Trigger>
            <Tooltip.Content>{t("editor.drag")}</Tooltip.Content>
          </Tooltip>
          <Textbox.InputWrapper className={styles.cellInput}>
            <Textbox.Input
              aria-label={t("editor.valueAria", { index: index + 1 })}
              className={styles.mono}
              inputMode={kind === "number" ? "numeric" : undefined}
              value={member.value}
              onChange={(event) => patch(member.key, { value: event.target.value })}
            />
          </Textbox.InputWrapper>
          <Textbox.InputWrapper className={styles.cellInput}>
            <Textbox.Input
              aria-label={t("editor.labelAria", { index: index + 1 })}
              value={member.name}
              onChange={(event) => patch(member.key, { name: event.target.value })}
            />
          </Textbox.InputWrapper>
          <input
            className={`${styles.descriptionInput} ${styles.descriptionCell}`}
            aria-label={t("editor.descriptionAria", { index: index + 1 })}
            placeholder={t("editor.descriptionCell")}
            value={member.description}
            onChange={(event) => patch(member.key, { description: event.target.value })}
          />
          <ContextMenu>
            <ContextMenu.Trigger trigger="click" align="end">
              <button
                type="button"
                className={styles.menuButton}
                aria-label={t("editor.rowMenu", { index: index + 1 })}>
                <MoreHorizontal size={15} />
              </button>
            </ContextMenu.Trigger>
            <ContextMenu.Content>
              {index > 0 && (
                <ContextMenu.Item
                  icon={<ArrowUp size={14} />}
                  onClick={() => onChange(move(members, index, index - 1))}>
                  {t("editor.moveUp")}
                </ContextMenu.Item>
              )}
              {index < members.length - 1 && (
                <ContextMenu.Item
                  icon={<ArrowDown size={14} />}
                  onClick={() => onChange(move(members, index, index + 1))}>
                  {t("editor.moveDown")}
                </ContextMenu.Item>
              )}
              <ContextMenu.DestructiveItem
                icon={<Trash2 size={14} />}
                onClick={() => onChange(members.filter((each) => each.key !== member.key))}>
                {t("editor.remove")}
              </ContextMenu.DestructiveItem>
            </ContextMenu.Content>
          </ContextMenu>
        </div>
      ))}
      <div className={`${styles.row} ${styles.addRow}`}>
        <Plus size={14} aria-hidden className={styles.addIcon} />
        <input
          className={styles.addInput}
          aria-label={t("editor.addAria")}
          placeholder={t("editor.addPlaceholder")}
          value={entry}
          onChange={(event) => setEntry(event.target.value)}
          onKeyDown={onEntryKey}
          onPaste={onEntryPaste}
        />
        <button
          type="button"
          className={`secondary-button small-button ${styles.addButton}`}
          disabled={!entry.trim()}
          onClick={() => addFrom(entry)}>
          <Plus size={13} aria-hidden />
          {t("editor.addValue")}
        </button>
      </div>
    </div>
  );
}
