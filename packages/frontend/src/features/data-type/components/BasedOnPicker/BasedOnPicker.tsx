"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { GripVertical, Plus, X } from "lucide-react";
import { usePopoverPosition } from "@/components/ui";
import { useT } from "@/i18n";
import type { DataTypeResponse } from "@core/schemas/data-type";
import { buildInheritanceView, findSelectableBases } from "../../inheritance";
import styles from "./BasedOnPicker.module.scss";

type BasedOnPickerProps = {
  dataTypeId?: string;
  value: string[];
  dataTypes: DataTypeResponse[];
  onChange: (baseTypeIds: string[]) => void;
  /** A base opens in a new tab, so the form here keeps its unsaved state. */
  buildTypeHref?: (dataTypeId: string) => string;
  disabled?: boolean;
  className?: string;
};

type BaseDetail = { id: string; name?: string; fieldCount: number; overlap?: { field: string; type: string } };

const VISIBLE_CHIPS = 2;
const MAX_BASES = 20;
const POPOVER_WIDTH = 400;
const POPOVER_MAX_HEIGHT = 520;
const VIEWPORT_GUTTER = 16;

const pickPopoverLeft = (anchorLeft: number) =>
  Math.max(VIEWPORT_GUTTER, Math.min(anchorLeft, window.innerWidth - POPOVER_WIDTH - VIEWPORT_GUTTER));

const moveItem = (ids: string[], from: number, to: number) => {
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
};

// Everything a base offers, its own fields and what it inherits itself.
function countFields(dataType: DataTypeResponse, dataTypes: DataTypeResponse[]) {
  const ownFields = dataType.fields.map(({ name, type, isRequired, isArray }) => ({ name, type, isRequired, isArray }));
  const inherited = buildInheritanceView({ dataTypeId: dataType.id, baseTypeIds: dataType.baseTypeIds ?? [], ownFields, dataTypes });
  return ownFields.length + inherited.usedFields.length;
}

// One field name a base shares with another base, declared separately there.
function buildBaseDetails(dataTypeId: string | undefined, value: string[], dataTypes: DataTypeResponse[]): BaseDetail[] {
  const view = buildInheritanceView({ dataTypeId, baseTypeIds: value, ownFields: [], dataTypes });
  const rows = view.groups.flatMap((group) => group.rows);
  const byId = new Map(dataTypes.map((dataType) => [dataType.id, dataType]));
  return value.map((id) => {
    const dataType = byId.get(id);
    if (!dataType) return { id, fieldCount: 0 };
    const shared = rows
      .filter((row) => row.via === id)
      .map((row) => ({ row, other: rows.find((o) => o.field.name === row.field.name && o.via !== id && o.declaredIn !== row.declaredIn) }))
      .find((entry) => entry.other);
    return {
      id,
      name: dataType.name,
      fieldCount: countFields(dataType, dataTypes),
      ...(shared?.other ? { overlap: { field: shared.row.field.name, type: byId.get(shared.other.via)?.name ?? "" } } : {}),
    };
  });
}

export default function BasedOnPicker({
  dataTypeId,
  value,
  dataTypes,
  onChange,
  buildTypeHref,
  disabled = false,
  className = "",
}: BasedOnPickerProps) {
  const t = useT("dataTypeBases");
  const [open, setOpen] = useState(false);
  const [focusSearch, setFocusSearch] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const position = usePopoverPosition(open, boxRef, POPOVER_MAX_HEIGHT);
  const popoverId = useId();

  const details = useMemo(() => buildBaseDetails(dataTypeId, value, dataTypes), [dataTypeId, value, dataTypes]);
  const readName = (detail: BaseDetail) => detail.name ?? t("picker.unknown");

  const openPopover = (opener: HTMLElement | null, withSearch: boolean) => {
    openerRef.current = opener;
    setFocusSearch(withSearch && !disabled);
    setOpen(true);
  };

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) openerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: globalThis.MouseEvent) => {
      const target = event.target as Node;
      if (boxRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      close(false);
    };
    // preventDefault keeps the surrounding <dialog> from treating Escape as its own cancel.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, close]);

  const remove = (id: string) => onChange(value.filter((other) => other !== id));

  const onBoxClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget && !(event.target as HTMLElement).dataset.fill) return;
    if (disabled && details.length === 0) return;
    openPopover(moreRef.current ?? addRef.current, details.length === 0);
  };

  const visible = details.slice(0, VISIBLE_CHIPS);
  const hidden = details.length - visible.length;

  const popover = open && position && (
    <div
      ref={popoverRef}
      id={popoverId}
      role="dialog"
      aria-label={t("picker.title")}
      tabIndex={-1}
      className={styles.popover}
      style={{ position: "fixed", left: pickPopoverLeft(position.left), top: position.top, bottom: position.bottom, maxHeight: POPOVER_MAX_HEIGHT }}>
      <BasesPanel
        dataTypeId={dataTypeId}
        value={value}
        details={details}
        dataTypes={dataTypes}
        disabled={disabled}
        focusSearch={focusSearch}
        readName={readName}
        onChange={onChange}
        buildTypeHref={buildTypeHref}
        panelRef={popoverRef}
      />
    </div>
  );

  return (
    <div className={`${styles.root} ${className}`}>
      <div
        ref={boxRef}
        className={`${styles.box} ${disabled ? styles.boxDisabled : ""}`}
        onClick={onBoxClick}>
        {visible.map((detail) => (
          <span key={detail.id} className={styles.chip} title={readName(detail)}>
            <span className={styles.chipName}>{readName(detail)}</span>
            {!disabled && (
              <button
                type="button"
                className={styles.chipRemove}
                aria-label={t("picker.remove", { name: readName(detail) })}
                onClick={() => remove(detail.id)}>
                <X size={12} aria-hidden />
              </button>
            )}
          </span>
        ))}
        {hidden > 0 && (
          <button
            ref={moreRef}
            type="button"
            className={styles.more}
            aria-label={t("picker.moreLabel", { count: hidden })}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? popoverId : undefined}
            onClick={(event) => (open ? close(false) : openPopover(event.currentTarget, false))}>
            {t("picker.more", { count: hidden })}
          </button>
        )}
        <span className={styles.fill} data-fill="true">
          {details.length === 0 && <span className={styles.placeholder} data-fill="true">{t("picker.none")}</span>}
        </span>
        {!disabled && value.length < MAX_BASES && (
          <button
            ref={addRef}
            type="button"
            className={styles.add}
            aria-label={t("picker.add")}
            title={t("picker.add")}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={(event) => (open ? close(false) : openPopover(event.currentTarget, true))}>
            <Plus size={13} aria-hidden />
          </button>
        )}
      </div>
      {typeof document !== "undefined" && popover
        ? // Into the surrounding <dialog>: the modal sits in the top layer and makes the rest inert.
          createPortal(popover, boxRef.current?.closest("dialog") ?? document.body)
        : null}
    </div>
  );
}

type BasesPanelProps = {
  dataTypeId?: string;
  value: string[];
  details: BaseDetail[];
  dataTypes: DataTypeResponse[];
  disabled: boolean;
  focusSearch: boolean;
  readName: (detail: BaseDetail) => string;
  onChange: (baseTypeIds: string[]) => void;
  buildTypeHref?: (dataTypeId: string) => string;
  panelRef: RefObject<HTMLDivElement | null>;
};

function BasesPanel({ dataTypeId, value, details, dataTypes, disabled, focusSearch, readName, onChange, buildTypeHref, panelRef }: BasesPanelProps) {
  const t = useT("dataTypeBases");
  const hintId = useId();
  const [dragged, setDragged] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [refocusId, setRefocusId] = useState<string | null>(null);
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusSearch) searchRef.current?.focus();
    else panelRef.current?.focus();
  }, [focusSearch, panelRef]);

  useEffect(() => {
    if (!refocusId) return;
    handles.current.get(refocusId)?.focus();
    setRefocusId(null);
  }, [refocusId, value]);

  const move = (id: string, to: number) => {
    const from = value.indexOf(id);
    if (from < 0 || to < 0 || to >= value.length || from === to) return;
    onChange(moveItem(value, from, to));
    const detail = details.find((entry) => entry.id === id);
    setAnnouncement(t("popover.moved", { name: detail ? readName(detail) : id, position: to + 1, count: value.length }));
    setRefocusId(id);
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLLIElement>, id: string, index: number) => {
    const onHandle = event.target === handles.current.get(id);
    if (!event.altKey && !onHandle) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    move(id, event.key === "ArrowUp" ? index - 1 : index + 1);
  };

  const onDrop = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault();
    if (dragged) move(dragged, index);
    setDragged(null);
  };

  return (
    <>
      <div className={styles.head}>
        <span className={styles.heading}>{t("popover.heading", { count: value.length })}</span>
        {!disabled && value.length > 1 && <span className={styles.dragHint}>{t("popover.dragHint")}</span>}
      </div>
      {details.length > 0 && (
        <ol className={styles.list}>
          {details.map((detail, index) => (
            <li
              key={detail.id}
              className={`${styles.row} ${dragged === detail.id ? styles.rowDragged : ""}`}
              draggable={!disabled}
              onDragStart={(event) => {
                event.dataTransfer?.setData("text/plain", detail.id);
                setDragged(detail.id);
              }}
              onDragOver={(event) => {
                if (dragged) event.preventDefault();
              }}
              onDrop={(event) => onDrop(event, index)}
              onDragEnd={() => setDragged(null)}
              onKeyDown={(event) => !disabled && onRowKeyDown(event, detail.id, index)}>
              {disabled ? (
                <span />
              ) : (
                <button
                  type="button"
                  ref={(node) => {
                    if (node) handles.current.set(detail.id, node);
                    else handles.current.delete(detail.id);
                  }}
                  className={styles.handle}
                  aria-label={t("popover.move", { name: readName(detail) })}
                  aria-describedby={hintId}>
                  <GripVertical size={13} aria-hidden />
                </button>
              )}
              <span className={styles.position}>{index + 1}</span>
              <span className={styles.body}>
                <span className={styles.name} title={readName(detail)}>
                  {readName(detail)}
                </span>
                <span className={styles.meta}>
                  {t("popover.fields", { count: detail.fieldCount })}
                  {detail.overlap && (
                    <span className={styles.overlap} title={t("popover.overlap", detail.overlap)}>
                      {" · "}
                      {t("popover.overlap", detail.overlap)}
                    </span>
                  )}
                </span>
              </span>
              {detail.name && buildTypeHref ? (
                <a
                  href={buildTypeHref(detail.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.open}
                  aria-label={t("newTab", { label: t("popover.openLabel", { name: detail.name }) })}>
                  {t("popover.open")}
                </a>
              ) : (
                <span />
              )}
              {disabled ? (
                <span />
              ) : (
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={t("picker.remove", { name: readName(detail) })}
                  onClick={() => onChange(value.filter((other) => other !== detail.id))}>
                  <X size={14} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <span id={hintId} className={styles.visuallyHidden}>
        {t("popover.moveHint")}
      </span>
      {!disabled &&
        (value.length < MAX_BASES ? (
          <BaseSearch
            dataTypeId={dataTypeId}
            value={value}
            dataTypes={dataTypes}
            inputRef={searchRef}
            onAdd={(id) => onChange([...value, id])}
          />
        ) : (
          <p className={styles.hint}>{t("popover.limit", { max: MAX_BASES })}</p>
        ))}
      <p className={styles.hint}>{t("popover.hint")}</p>
      <span className={styles.visuallyHidden} role="status">
        {announcement}
      </span>
    </>
  );
}

type BaseSearchProps = {
  dataTypeId?: string;
  value: string[];
  dataTypes: DataTypeResponse[];
  inputRef: RefObject<HTMLInputElement | null>;
  onAdd: (id: string) => void;
};

function BaseSearch({ dataTypeId, value, dataTypes, inputRef, onAdd }: BaseSearchProps) {
  const t = useT("dataTypeBases");
  const listId = useId();
  const [query, setQuery] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [active, setActive] = useState(0);

  const selectable = useMemo(() => findSelectableBases(dataTypeId, value, dataTypes), [dataTypeId, value, dataTypes]);
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? selectable.filter((candidate) => candidate.name.toLowerCase().includes(needle)) : selectable;
  }, [query, selectable]);

  const add = (id: string) => {
    onAdd(id);
    setQuery("");
    setActive(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setListOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (matches.length === 0 ? 0 : (current + step + matches.length) % matches.length));
      return;
    }
    if (event.key === "Enter" && listOpen && matches[active]) {
      event.preventDefault();
      add(matches[active]!.id);
    }
  };

  const activeId = listOpen && matches[active] ? `${listId}-${matches[active]!.id}` : undefined;
  const emptyText = selectable.length === 0 ? t("popover.noneLeft") : t("popover.noMatch");

  return (
    <div className={styles.search}>
      <label className={styles.searchRow}>
        <Plus size={13} aria-hidden className={styles.searchIcon} />
        <input
          ref={inputRef}
          className={styles.searchInput}
          value={query}
          placeholder={t("popover.search")}
          aria-label={t("picker.add")}
          role="combobox"
          aria-expanded={listOpen}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setListOpen(true);
          }}
          onFocus={() => setListOpen(true)}
          onBlur={() => setListOpen(false)}
          onKeyDown={onKeyDown}
        />
      </label>
      {listOpen && (
        <ul id={listId} role="listbox" aria-label={t("picker.add")} className={styles.options}>
          {matches.length === 0 ? (
            <li className={styles.empty}>{emptyText}</li>
          ) : (
            matches.map((candidate, index) => (
              <li
                key={candidate.id}
                id={`${listId}-${candidate.id}`}
                role="option"
                aria-selected={index === active}
                className={`${styles.option} ${index === active ? styles.optionActive : ""}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => add(candidate.id)}>
                <span className={styles.optionName} title={candidate.name}>
                  {candidate.name}
                </span>
                <span className={styles.optionMeta}>{t("popover.fields", { count: candidate.fields.length })}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
