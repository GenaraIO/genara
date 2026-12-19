"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Info,
  LoaderCircle,
  X,
} from "lucide-react";
import { MAX_VISIBLE, useToastStore, type ToastData, type ToastVariant } from "@/store/toastStore";
import { useT } from "@/i18n";
import { noModal, subscribeModals, topModal } from "../modalStack";
import styles from "./Toaster.module.scss";

const ICONS: Record<ToastVariant, typeof AlertCircle> = {
  error: AlertCircle,
  success: Check,
  warning: AlertTriangle,
  info: Info,
  running: LoaderCircle,
};

function ToastItem({ toast }: { toast: ToastData }) {
  const t = useT("ui");
  const dismiss = useToastStore((s) => s.dismiss);
  const pause = useToastStore((s) => s.pause);
  const resume = useToastStore((s) => s.resume);

  const Icon = ICONS[toast.variant];
  const percent =
    typeof toast.progress === "number"
      ? Math.round(Math.min(100, Math.max(0, toast.progress * 100)))
      : null;

  return (
    <div
      className={`${styles.toast} ${styles[toast.variant]} ${toast.isLeaving ? styles.leaving : ""}`}
      onMouseEnter={() => pause(toast.id)}
      onMouseLeave={() => resume(toast.id)}
      onFocus={() => pause(toast.id)}
      onBlur={() => resume(toast.id)}
      role={toast.variant === "error" ? "alert" : "status"}>
      <Icon
        size={14}
        className={`${styles.icon} ${toast.variant === "running" ? styles.spinning : ""}`}
      />
      <div className={styles.body}>
        <p className={styles.title}>{toast.message}</p>
        {toast.detail && <p className={styles.detail}>{toast.detail}</p>}
        {toast.action && (
          <div className={styles.actions}>
            <button
              className={styles.action}
              onClick={() => {
                toast.action?.onClick();
                dismiss(toast.id);
              }}>
              {toast.action.label}
            </button>
            <button className={styles.secondaryAction} onClick={() => dismiss(toast.id)}>
              {t("toast.dismiss")}
            </button>
          </div>
        )}
      </div>
      <button
        className={styles.closeButton}
        onClick={() => dismiss(toast.id)}
        aria-label={t("toast.dismissNotification")}>
        <X size={17} />
      </button>
      {percent !== null && (
        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}>
          <div className={styles.progressBar} style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}

export default function Toaster() {
  const t = useT("ui");
  const toasts = useToastStore((s) => s.toasts);
  const [expanded, setExpanded] = useState(false);
  const [mounted, setMounted] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Portalled into the top modal, not just a popover: showModal() makes everything outside inert.
  const host = useSyncExternalStore(subscribeModals, topModal, noModal);

  useEffect(() => setMounted(true), []);

  const staying = toasts.filter((entry) => !entry.isLeaving);
  const overflow = Math.max(0, staying.length - MAX_VISIBLE);

  useEffect(() => {
    if (overflow === 0) setExpanded(false);
  }, [overflow]);

  // Collapsed toasts keep expiring on the store's timer, so an unopened pill still drains.
  const collapsed = expanded
    ? new Set<string>()
    : new Set(staying.slice(0, overflow).map((entry) => entry.id));

  // Re-promote unconditionally: the top layer is ordered by promotion, so a later dialog covers us.
  // `manual`, because the light dismiss of `auto` closes the toaster on a click inside the dialog.
  useLayoutEffect(() => {
    const container = containerRef.current;
    // Set here, not in markup: without the Popover API the UA sheet would hide it for good.
    if (!container || typeof container.showPopover !== "function") return;
    container.setAttribute("popover", "manual");
    try {
      if (container.matches(":popover-open")) container.hidePopover();
      container.showPopover();
    } catch {
      container.removeAttribute("popover");
    }
  }, [host, mounted]);

  // Rendered even without toasts: a screen reader only announces into a region it already watches.
  if (!mounted) return null;

  return createPortal(
    <div ref={containerRef} className={styles.container} aria-live="polite">
      {toasts
        .filter((entry) => !collapsed.has(entry.id))
        .map((entry) => (
          <ToastItem key={entry.id} toast={entry} />
        ))}
      {overflow > 0 && (
        <button className={styles.countPill} onClick={() => setExpanded((v) => !v)}>
          {expanded ? t("toast.showLess") : t("toast.more", { count: overflow })}
          {expanded ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        </button>
      )}
    </div>,
    host ?? document.body,
  );
}
