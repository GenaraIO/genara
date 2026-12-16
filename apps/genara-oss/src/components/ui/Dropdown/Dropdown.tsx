"use client";
import React, { Children, Fragment, isValidElement, useState, ReactNode, useEffect, useRef, useContext, createContext } from "react";
import { useT } from "@/i18n";
import { useMenuKeys } from "../useMenuKeys";
import styles from "./Dropdown.module.scss";

type DropdownVariant = "input" | "menu";

interface DropdownCtx {
  close: () => void;
  variant: DropdownVariant;
}
const DropdownContext = createContext<DropdownCtx>({ close: () => {}, variant: "input" });

export function useDropdownClose() {
  return useContext(DropdownContext).close;
}

interface DropdownRootProps {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  defaultOpen?: boolean;
  variant?: DropdownVariant;
}

interface DropdownTriggerProps {
  children?: ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  value?: string;
  isOpen?: boolean;
  onToggle?: (isOpen: boolean) => void;
}

interface DropdownContentProps {
  children: ReactNode;
  className?: string;
  isOpen?: boolean;
}

interface DropdownItemProps {
  children: ReactNode;
  value: string;
  onClick?: (value: string) => void;
  className?: string;
  disabled?: boolean;
  selected?: boolean;
  keepOpen?: boolean;
}

const hasRenderable = (children: ReactNode): boolean =>
  Children.toArray(children).some((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? hasRenderable(child.props.children)
      : child !== "",
  );

const DropdownTrigger = ({
  children,
  onClick,
  className = "",
  disabled = false,
  placeholder,
  value,
  isOpen,
  onToggle,
}: DropdownTriggerProps) => {
  const { variant } = useContext(DropdownContext);
  const [internalIsOpen, setInternalIsOpen] = useState(false);

  const currentIsOpen = isOpen !== undefined ? isOpen : internalIsOpen;

  const toggle = () => {
    if (onClick) {
      onClick();
    } else if (onToggle) {
      onToggle(!currentIsOpen);
    } else {
      setInternalIsOpen(!internalIsOpen);
    }
  };

  const handleClick = () => {
    if (!disabled) toggle();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (currentIsOpen || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    toggle();
  };

  const triggerClass = variant === "menu" ? styles.menuTrigger : "";

  return (
    <button
      type="button"
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      disabled={disabled}
      className={`${styles.trigger} ${triggerClass} ${className}`}
      aria-haspopup={variant === "menu" ? "menu" : "listbox"}
      aria-expanded={currentIsOpen}>
      <span className={styles.triggerContent}>{value || children || placeholder}</span>
      <span className={styles.chevron}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path
            d="M4 6L8 10L12 6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  );
};

DropdownTrigger.displayName = "DropdownTrigger";

const DropdownContent = ({ children, className = "", isOpen = false }: DropdownContentProps) => {
  const { close, variant } = useContext(DropdownContext);
  const t = useT("ui");
  const ref = useRef<HTMLDivElement>(null);
  const handleKeyDown = useMenuKeys(ref, isOpen, close);
  if (!isOpen) return null;
  // Items mapped from an empty list leave nothing to render; an open, blank menu gives no answer.
  const isEmpty = !hasRenderable(children);

  const contentClass = variant === "menu" ? styles.menuContent : "";

  return (
    <div
      ref={ref}
      className={`${styles.content} ${contentClass} ${className}`}
      role={variant === "menu" ? "menu" : "listbox"}
      onKeyDown={handleKeyDown}>
      {isEmpty ? (
        <div className={styles.empty} role="status">
          {t("select.noOptions")}
        </div>
      ) : (
        children
      )}
    </div>
  );
};

const DropdownItem = ({
  children,
  value,
  onClick,
  className = "",
  disabled = false,
  selected = false,
  keepOpen = false,
}: DropdownItemProps) => {
  const { close, variant } = useContext(DropdownContext);

  const handleClick = () => {
    if (disabled) return;
    onClick?.(value);
    if (!keepOpen) close();
  };

  const itemClass = variant === "menu" ? styles.menuItem : "";

  return (
    <div
      className={`${styles.item} ${itemClass} ${selected ? styles.selected : ""} ${
        disabled ? styles.itemDisabled : ""
      } ${className}`}
      onClick={handleClick}
      role={variant === "menu" ? "menuitem" : "option"}
      aria-selected={variant === "menu" ? undefined : selected}
      aria-current={variant === "menu" && selected ? "true" : undefined}
      tabIndex={-1}
      aria-disabled={disabled}>
      {children}
    </div>
  );
};

const DropdownSeparator = ({ className = "" }: { className?: string }) => (
  <div className={`${styles.separator} ${className}`} role="separator" />
);

const DropdownRoot = ({
  children,
  style,
  className = "",
  defaultOpen = false,
  variant = "input",
}: DropdownRootProps) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const rootRef = useRef<HTMLDivElement>(null);

  const handleToggle = (newIsOpen: boolean) => {
    setIsOpen(newIsOpen);
  };

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const enhancedChildren = React.Children.map(children, (child) => {
    if (React.isValidElement(child)) {
      if (child.type === DropdownTrigger) {
        return React.cloneElement(child as React.ReactElement<DropdownTriggerProps>, {
          isOpen,
          onToggle: handleToggle,
        });
      }

      if (child.type === DropdownContent) {
        return React.cloneElement(child as React.ReactElement<DropdownContentProps>, {
          isOpen,
        });
      }
    }

    return child;
  });

  const wrapperClass = variant === "menu" ? styles.menuWrapper : styles.dropdownWrapper;

  return (
    <DropdownContext.Provider value={{ close: () => setIsOpen(false), variant }}>
      <div
        ref={rootRef}
        style={style}
        className={`${styles.formGroup} ${wrapperClass} ${isOpen ? styles.open : ""} ${className}`}>
        {enhancedChildren}
      </div>
    </DropdownContext.Provider>
  );
};

const Dropdown = Object.assign(DropdownRoot, {
  Trigger: DropdownTrigger,
  Content: DropdownContent,
  Item: DropdownItem,
  Separator: DropdownSeparator,
});

export default Dropdown;
