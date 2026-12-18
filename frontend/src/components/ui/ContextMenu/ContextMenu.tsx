"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";
import { useMenuKeys } from "../useMenuKeys";
import styles from "./ContextMenu.module.scss";


interface ContextMenuCtx {
  isOpen: boolean;
  position: { x: number; y: number };
  open: (x: number, y: number) => void;
  close: () => void;
}

const ContextMenuContext = createContext<ContextMenuCtx | null>(null);

function useContextMenu() {
  const ctx = useContext(ContextMenuContext);
  if (!ctx) throw new Error("ContextMenu sub-components must be used inside <ContextMenu>");
  return ctx;
}


/** Lets custom markup inside <ContextMenu.Content> dismiss the menu itself. */
export function useContextMenuClose() {
  return useContextMenu().close;
}

/** Opens the menu at a point, for a host that owns its own right-click (a canvas, an SVG edge). */
export function useContextMenuOpen() {
  return useContextMenu().open;
}

interface ContextMenuRootProps {
  children: ReactNode;
  className?: string;
}

const ContextMenuRoot = ({ children, className = "" }: ContextMenuRootProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  const open = useCallback((x: number, y: number) => {
    setPosition({ x, y });
    setIsOpen(true);
  }, []);

  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) close();
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen, close]);

  return (
    <ContextMenuContext.Provider value={{ isOpen, position, open, close }}>
      <div ref={menuRef} className={className}>
        {children}
      </div>
    </ContextMenuContext.Provider>
  );
};


interface ContextMenuTriggerProps {
  children: ReactNode;
  className?: string;
  /** "context" = right-click (default), "click" = left-click */
  trigger?: "context" | "click";
  /** Menu alignment relative to trigger for click mode. Default: "start" */
  align?: "start" | "end";
  /** Called only as the menu opens, so stale content can refetch on demand instead of polling. */
  onOpen?: () => void;
}

const ContextMenuTrigger = ({
  children,
  className = "",
  trigger = "context",
  align = "start",
  onOpen,
}: ContextMenuTriggerProps) => {
  const { open, close, isOpen } = useContextMenu();
  const ref = useRef<HTMLDivElement>(null);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onOpen?.();
    open(e.clientX, e.clientY);
  };

  // Menus often sit inside a link or clickable row; without this the trigger also activates it.
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOpen) {
      close();
      return;
    }
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const x = align === "end" ? rect.right : rect.left;
    onOpen?.();
    open(x, rect.bottom + 4);
  };

  return (
    <div
      ref={ref}
      className={`${styles.trigger} ${className}`}
      onContextMenu={trigger === "context" ? handleContextMenu : undefined}
      onClick={trigger === "click" ? handleClick : undefined}>
      {children}
    </div>
  );
};


const VIEWPORT_GUTTER = 8;

// Flipping alone can still push a wide menu past the left or top edge on a narrow screen.
function clampToViewport(start: number, size: number, viewport: number) {
  const max = viewport - size - VIEWPORT_GUTTER;
  return Math.max(VIEWPORT_GUTTER, Math.min(start, max));
}

interface ContextMenuContentProps {
  children: ReactNode;
  className?: string;
}

const ContextMenuContent = ({ children, className = "" }: ContextMenuContentProps) => {
  const { isOpen, position, close } = useContextMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [adjustedPos, setAdjustedPos] = useState(position);
  const handleKeyDown = useMenuKeys(ref, isOpen, close);

  useEffect(() => {
    if (!isOpen || !ref.current) return;
    const { innerWidth, innerHeight } = window;
    const { offsetWidth, offsetHeight } = ref.current;
    setAdjustedPos({
      x: clampToViewport(
        position.x + offsetWidth > innerWidth ? position.x - offsetWidth : position.x,
        offsetWidth,
        innerWidth,
      ),
      y: clampToViewport(
        position.y + offsetHeight > innerHeight ? position.y - offsetHeight : position.y,
        offsetHeight,
        innerHeight,
      ),
    });
  }, [isOpen, position]);

  if (!isOpen) return null;

  return (
    <div
      ref={ref}
      className={`${styles.content} ${className}`}
      style={{ top: adjustedPos.y, left: adjustedPos.x }}
      role="menu"
      onKeyDown={handleKeyDown}>
      {children}
    </div>
  );
};


interface ContextMenuItemProps {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
  icon?: ReactNode;
  shortcut?: string;
  trailing?: ReactNode;
}

const ContextMenuItem = ({
  children,
  onClick,
  className = "",
  disabled = false,
  icon,
  shortcut,
  trailing,
}: ContextMenuItemProps) => {
  const { close } = useContextMenu();

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    onClick?.();
    close();
  };

  return (
    <div
      className={`${styles.item} ${disabled ? styles.disabled : ""} ${className}`}
      onClick={handleClick}
      role="menuitem"
      tabIndex={-1}
      aria-disabled={disabled}>
      {icon && <span className={styles.itemIcon}>{icon}</span>}
      <span className={styles.itemLabel}>{children}</span>
      {trailing && <span className={styles.itemTrailing}>{trailing}</span>}
      {shortcut && <span className={styles.shortcut}>{shortcut}</span>}
    </div>
  );
};


const ContextMenuDestructiveItem = ({ className = "", ...props }: ContextMenuItemProps) => (
  <ContextMenuItem {...props} className={`${styles.destructive} ${className}`} />
);


interface ContextMenuSeparatorProps {
  className?: string;
}

const ContextMenuSeparator = ({ className = "" }: ContextMenuSeparatorProps) => (
  <div className={`${styles.separator} ${className}`} role="separator" />
);


interface ContextMenuLabelProps {
  children: ReactNode;
  className?: string;
}

const ContextMenuLabel = ({ children, className = "" }: ContextMenuLabelProps) => (
  <div className={`${styles.label} ${className}`}>{children}</div>
);


ContextMenuRoot.displayName = "ContextMenu";
ContextMenuTrigger.displayName = "ContextMenu.Trigger";
ContextMenuContent.displayName = "ContextMenu.Content";
ContextMenuItem.displayName = "ContextMenu.Item";
ContextMenuDestructiveItem.displayName = "ContextMenu.DestructiveItem";
ContextMenuSeparator.displayName = "ContextMenu.Separator";
ContextMenuLabel.displayName = "ContextMenu.Label";


const ContextMenu = Object.assign(ContextMenuRoot, {
  Trigger: ContextMenuTrigger,
  Content: ContextMenuContent,
  Item: ContextMenuItem,
  DestructiveItem: ContextMenuDestructiveItem,
  Separator: ContextMenuSeparator,
  Label: ContextMenuLabel,
});

export default ContextMenu;
