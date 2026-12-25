"use client";

import React, { createContext, useContext, useState, ReactNode, type CSSProperties } from "react";
import { Trash2, X } from "lucide-react";
import { useT } from "@/i18n";
import { useModalDialog } from "../useModalDialog";
import styles from "./Modal.module.scss";

interface ModalContextType {
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

const ModalContext = createContext<ModalContextType | undefined>(undefined);

export function useModalContext() {
  const context = useContext(ModalContext);
  if (!context) {
    throw new Error("Modal components must be used within a Modal provider");
  }
  return context;
}

// Uncontrolled by default; pass open/onOpenChange when the opener cannot wrap a Trigger.
function ModalRoot({
  children,
  open: controlledOpen,
  onOpenChange,
}: {
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isOpen = controlledOpen ?? uncontrolledOpen;

  const set = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const open = () => set(true);
  const close = () => set(false);

  return <ModalContext.Provider value={{ isOpen, open, close }}>{children}</ModalContext.Provider>;
}

function ModalTrigger({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  const { open } = useModalContext();

  return (
    <div
      onClick={() => {
        open();
        onClick?.();
      }}>
      {children}
    </div>
  );
}

export type ModalVariant = "default" | "entity";

function ModalContent({
  children,
  className,
  closeOnEscape = true,
  dismissOnBackdrop = true,
  width,
  fullscreenBelow,
  variant = "default",
  label,
}: {
  children: ReactNode;
  className?: string;
  closeOnEscape?: boolean;
  dismissOnBackdrop?: boolean;
  width?: string;
  // Fills the screen without border or radius below 1024 px, as a sheet on small screens.
  fullscreenBelow?: boolean;
  variant?: ModalVariant;
  label?: string;
}) {
  const { isOpen, close } = useModalContext();
  const dialog = useModalDialog(close, { closeOnEscape, dismissOnBackdrop });

  if (!isOpen) return null;

  return (
    <dialog className={styles.modalBackdrop} aria-label={label} {...dialog}>
      <div
        className={`${className || ""} ${styles.modalContent} ${variant === "entity" ? styles.entity : ""} ${fullscreenBelow ? styles.fullscreenBelow : ""}`}
        style={width ? ({ "--modal-width": width } as CSSProperties) : undefined}
        onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </dialog>
  );
}

function ModalHeader({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`${className || ""} ${styles.modalHeader} `}>{children}</div>;
}

function ModalHeading({
  eyebrow,
  description,
  children,
  className,
}: {
  eyebrow?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {eyebrow && <p className={styles.modalEyebrow}>{eyebrow}</p>}
      <h2 className={styles.modalTitle}>{children}</h2>
      {description && <p className={styles.modalLead}>{description}</p>}
    </div>
  );
}

function ModalActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`${className || ""} ${styles.modalActions}`}>{children}</div>;
}

/**
 * The way to delete what the dialog edits, at the left of its footer. `children` is the question asked first; it gets the
 * call that takes the question away again.
 */
function ModalDelete({ children, disabled }: { children: (close: () => void) => ReactNode; disabled?: boolean }) {
  const t = useT("common");
  const [asking, setAsking] = useState(false);

  return (
    <>
      <button type="button" className={`danger-outline-button medium-button ${styles.modalDelete}`} onClick={() => setAsking(true)} disabled={disabled}>
        <Trash2 size={14} />
        {t("action.delete")}
      </button>
      {asking && children(() => setAsking(false))}
    </>
  );
}

function ModalBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`${className || ""} ${styles.modalBody} `}>{children}</div>;
}

function ModalFooter({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`${className || ""} ${styles.modalFooter} `}>{children}</div>;
}

function ModalClose({ label }: { label?: string }) {
  const { close } = useModalContext();
  const t = useT("ui");
  const text = label ?? t("close");

  return (
    <button className={styles.modalCloseButton} onClick={close} title={text} aria-label={text}>
      <X size={16} />
    </button>
  );
}

function ModalBar({ children, className }: { children: ReactNode; className?: string }) {
  return <header className={`${className || ""} ${styles.bar}`}>{children}</header>;
}

function ModalBarTitle({ children, subtitle }: { children: ReactNode; subtitle?: string }) {
  return (
    <span className={styles.barTitle}>
      <span className={styles.barName}>{children}</span>
      {subtitle && <span className={styles.barSubtitle}>{subtitle}</span>}
    </span>
  );
}

function ModalBarButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button type="button" className={styles.barButton} aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

const Modal = Object.assign(ModalRoot, {
  Trigger: ModalTrigger,
  Content: ModalContent,
  Header: ModalHeader,
  Heading: ModalHeading,
  Body: ModalBody,
  Footer: ModalFooter,
  Actions: ModalActions,
  Delete: ModalDelete,
  Close: ModalClose,
  Bar: ModalBar,
  BarTitle: ModalBarTitle,
  BarButton: ModalBarButton,
});

export default Modal;
