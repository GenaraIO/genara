"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowUpRight, ListTree, X } from "lucide-react";
import styles from "./DataTypeFieldsPopover.module.scss";
import { usePopoverPosition } from "@/components/ui";
import { useT } from "@/i18n";
import { useProjectAddress } from "@/features/project";
import { ROUTES } from "@/utils/routes";
import type { DataTypeResponse } from "@core/schemas/data-type";

const POPOVER_MAX_HEIGHT = 420;
const POPOVER_WIDTH = 350;
const VIEWPORT_GUTTER = 16;

// Right-aligned to the trigger, but never past the left edge of a narrow screen.
function pickRightOffset(anchorRight: number) {
  const width = Math.min(POPOVER_WIDTH, window.innerWidth - VIEWPORT_GUTTER * 2);
  return Math.min(window.innerWidth - anchorRight, window.innerWidth - width - VIEWPORT_GUTTER);
}

interface Props {
  dataType: DataTypeResponse;
  fieldTypeOptions: { label: string; value: string }[];
  className?: string;
}

export default function DataTypeFieldsPopover({
  dataType,
  fieldTypeOptions,
  className = "",
}: Props) {
  const t = useT("endpoint");
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const position = usePopoverPosition(open, triggerRef, POPOVER_MAX_HEIGHT);
  const popoverId = useId();
  const headingId = useId();
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const { ref } = useProjectAddress(projectSlug);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      close(false);
    };
    // preventDefault keeps the surrounding <dialog> from treating Escape as its own cancel.
    const onKeyDown = (event: KeyboardEvent) => {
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

  const measureHidden = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const visibleBottom = list.scrollTop + list.clientHeight;
    const rows = Array.from(list.children) as HTMLElement[];
    setHidden(rows.filter((row) => row.offsetTop + row.offsetHeight / 2 > visibleBottom).length);
  }, []);

  useEffect(() => {
    if (!open || !position) return;
    popoverRef.current?.focus();
    measureHidden();
  }, [open, position, measureHidden]);

  const typeLabel = (type: string, isReference?: boolean) =>
    isReference ? type : (fieldTypeOptions.find((o) => o.value === type)?.label ?? type);

  const fields = dataType.fields;
  const count = t("popover.fields", { count: fields.length });

  const popover = open && position && (
    <div
      ref={popoverRef}
      id={popoverId}
      role="dialog"
      aria-labelledby={headingId}
      tabIndex={-1}
      className={styles.popover}
      style={{
        position: "fixed",
        right: pickRightOffset(position.left + position.width),
        top: position.top,
        bottom: position.bottom,
        maxHeight: POPOVER_MAX_HEIGHT,
      }}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && (popoverRef.current?.contains(next) || triggerRef.current?.contains(next)))
          return;
        if (next) close(false);
      }}>
      <div className={styles.head}>
        <span id={headingId} className={styles.name}>
          {dataType.name}
        </span>
        <span className={styles.count}>{count}</span>
        <button
          type="button"
          className={styles.close}
          onClick={() => close(true)}
          aria-label={t("popover.close")}>
          <X size={14} />
        </button>
      </div>

      {fields.length === 0 ? (
        <p className={styles.empty}>{t("popover.noFields")}</p>
      ) : (
        <ul ref={listRef} className={styles.list} onScroll={measureHidden}>
          {fields.map((field) => (
            <li key={field.name} className={styles.row} title={field.description ?? undefined}>
              <code className={styles.fieldName}>{field.name}</code>
              <code className={styles.fieldType}>
                {typeLabel(field.type, field.isReference)}
                {field.isArray && "[]"}
              </code>
              <span className={styles.required}>{field.isRequired && t("popover.required")}</span>
            </li>
          ))}
        </ul>
      )}

      <div className={styles.foot}>
        <Link
          className={styles.open}
          href={ROUTES.projectDataTypeDetail(ref, dataType.id)}
          target="_blank"
          rel="noopener noreferrer">
          {t("popover.open")}
          <ArrowUpRight size={13} aria-hidden />
        </Link>
        {hidden > 0 && <span className={styles.more}>{t("popover.more", { count: hidden })}</span>}
      </div>
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.trigger} ${open ? styles.triggerOpen : ""} ${className}`}
        onClick={() => (open ? close(false) : setOpen(true))}
        aria-label={t("popover.show", { name: dataType.name })}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}>
        <ListTree size={14} />
      </button>
      {typeof document !== "undefined" && popover
        ? // Into the surrounding <dialog>: the modal sits in the top layer and makes the rest inert.
          createPortal(popover, triggerRef.current?.closest("dialog") ?? document.body)
        : null}
    </>
  );
}
