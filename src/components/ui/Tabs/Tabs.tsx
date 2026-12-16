"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import styles from "./Tabs.module.scss";

export type TabsOrientation = "horizontal" | "vertical";
export type TabsVariant = "pill" | "underline";
export type TabsSize = "sm" | "md";

type TabsContextValue = {
  value: string;
  baseId: string;
  orientation: TabsOrientation;
  select: (value: string) => void;
  hasPanel: (value: string) => boolean;
  registerPanel: (value: string) => void;
  unregisterPanel: (value: string) => void;
};

const TabsContext = createContext<TabsContextValue | undefined>(undefined);

function useTabsContext() {
  const context = useContext(TabsContext);
  if (!context) throw new Error("Tabs parts must be used within Tabs.Root");
  return context;
}

interface TabsRootProps {
  children: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  orientation?: TabsOrientation;
  className?: string;
}

const TabsRoot = ({
  children,
  value,
  onValueChange,
  orientation = "horizontal",
  className = "",
}: TabsRootProps) => {
  const baseId = useId();
  const [panels, setPanels] = useState<string[]>([]);

  const registerPanel = useCallback((panel: string) => {
    setPanels((current) => (current.includes(panel) ? current : [...current, panel]));
  }, []);

  const unregisterPanel = useCallback((panel: string) => {
    setPanels((current) => current.filter((entry) => entry !== panel));
  }, []);

  const hasPanel = useCallback((panel: string) => panels.includes(panel), [panels]);

  return (
    <TabsContext.Provider
      value={{
        value,
        baseId,
        orientation,
        select: onValueChange,
        hasPanel,
        registerPanel,
        unregisterPanel,
      }}>
      <div className={`${styles.root} ${styles[orientation]} ${className}`}>{children}</div>
    </TabsContext.Provider>
  );
};

interface TabsListProps {
  children: ReactNode;
  label: string;
  variant?: TabsVariant;
  // Chip height of the pill style: md is the default, sm the compact filter chip.
  size?: TabsSize;
  className?: string;
}

const TabsList = ({ children, label, variant = "pill", size = "md", className = "" }: TabsListProps) => {
  const { orientation } = useTabsContext();
  return (
    <div
      role="tablist"
      aria-label={label}
      aria-orientation={orientation}
      className={`${styles.list} ${styles[`list_${orientation}`]} ${variant === "underline" ? styles.list_underline : ""} ${size === "sm" ? styles.list_sm : ""} ${className}`}>
      {children}
    </div>
  );
};

interface TabsTabProps {
  children: ReactNode;
  value: string;
  disabled?: boolean;
  title?: string;
  className?: string;
}

// Tab order comes from the DOM, not a registry, so a conditionally rendered tab cannot desync it.
const TabsTab = ({ children, value, disabled = false, title, className = "" }: TabsTabProps) => {
  const { value: active, baseId, orientation, select, hasPanel } = useTabsContext();
  const isActive = value === active;

  const move = (event: KeyboardEvent<HTMLButtonElement>, direction: 1 | -1) => {
    const list = event.currentTarget.closest('[role="tablist"]');
    if (list === null) return;
    const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])')];
    const index = tabs.indexOf(event.currentTarget);
    const next = tabs[(index + direction + tabs.length) % tabs.length];
    if (next === undefined) return;
    next.focus();
    const nextValue = next.dataset.value;
    if (nextValue !== undefined) select(nextValue);
  };

  const edge = (event: KeyboardEvent<HTMLButtonElement>, which: "first" | "last") => {
    const list = event.currentTarget.closest('[role="tablist"]');
    if (list === null) return;
    const tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])')];
    const target = which === "first" ? tabs[0] : tabs[tabs.length - 1];
    if (target === undefined) return;
    target.focus();
    const nextValue = target.dataset.value;
    if (nextValue !== undefined) select(nextValue);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const forward = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
    const backward = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";

    if (event.key === forward) {
      event.preventDefault();
      move(event, 1);
    } else if (event.key === backward) {
      event.preventDefault();
      move(event, -1);
    } else if (event.key === "Home") {
      event.preventDefault();
      edge(event, "first");
    } else if (event.key === "End") {
      event.preventDefault();
      edge(event, "last");
    }
  };

  return (
    <button
      type="button"
      role="tab"
      id={`${baseId}-tab-${value}`}
      data-value={value}
      aria-selected={isActive}
      aria-controls={hasPanel(value) ? `${baseId}-panel-${value}` : undefined}
      tabIndex={isActive ? 0 : -1}
      disabled={disabled}
      title={title}
      className={`${styles.tab} ${isActive ? styles.tabActive : ""} ${className}`}
      onClick={() => select(value)}
      onKeyDown={onKeyDown}>
      {children}
    </button>
  );
};

interface TabsCountProps {
  children: ReactNode;
  className?: string;
}

const TabsCount = ({ children, className = "" }: TabsCountProps) => (
  <span className={`${styles.count} ${className}`}>{children}</span>
);

interface TabsPanelProps {
  children: ReactNode;
  value: string;
  className?: string;
}

const TabsPanel = ({ children, value, className = "" }: TabsPanelProps) => {
  const { value: active, baseId, registerPanel, unregisterPanel } = useTabsContext();

  useEffect(() => {
    registerPanel(value);
    return () => unregisterPanel(value);
  }, [registerPanel, unregisterPanel, value]);

  if (value !== active) return null;

  return (
    <div
      role="tabpanel"
      id={`${baseId}-panel-${value}`}
      aria-labelledby={`${baseId}-tab-${value}`}
      tabIndex={0}
      className={`${styles.panel} ${className}`}>
      {children}
    </div>
  );
};

TabsRoot.displayName = "TabsRoot";
TabsList.displayName = "TabsList";
TabsTab.displayName = "TabsTab";
TabsCount.displayName = "TabsCount";
TabsPanel.displayName = "TabsPanel";

const Tabs = Object.assign(TabsRoot, {
  Root: TabsRoot,
  List: TabsList,
  Tab: TabsTab,
  Count: TabsCount,
  Panel: TabsPanel,
});

export default Tabs;
