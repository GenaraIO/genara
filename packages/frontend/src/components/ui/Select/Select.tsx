"use client";

import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Loader2, Search, X } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./Select.module.scss";
import { usePopoverPosition } from "../usePopoverPosition";

export type SelectOption = {
  label: string;
  value: string;
  // A small mark before the label, in the menu and on the chip: a logo, a colour dot.
  icon?: ReactNode;
  hint?: string;
  group?: string;
  disabled?: boolean;
};

type SelectContextValue = {
  value: string;
  values: string[];
  multiple: boolean;
  open: boolean;
  disabled: boolean;
  query: string;
  matches: SelectOption[];
  total: number;
  activeIndex: number;
  listId: string;
  searchRef: React.RefObject<HTMLInputElement | null>;
  setQuery: (query: string) => void;
  setActiveIndex: (index: number) => void;
  setOpen: (open: boolean) => void;
  setSearchMounted: (mounted: boolean) => void;
  choose: (option: SelectOption) => void;
  registerAction: (id: string, run: () => void) => void;
  unregisterAction: (id: string) => void;
  actionIndex: (id: string) => number;
  handleKeyDown: (event: KeyboardEvent) => void;
};

const SelectContext = createContext<SelectContextValue | undefined>(undefined);

// Root renders the label, Input the trigger; an Input's own id is reported so htmlFor matches.
type SelectFieldContextValue = {
  fieldId: string;
  useFieldId: (id: string) => void;
};

const SelectFieldContext = createContext<SelectFieldContextValue | undefined>(undefined);

function useSelectFieldId(ownId?: string): string | undefined {
  const context = useContext(SelectFieldContext);
  useEffect(() => {
    if (ownId) context?.useFieldId(ownId);
  }, [context, ownId]);
  return ownId ?? context?.fieldId;
}

function useSelectContext() {
  const context = useContext(SelectContext);
  if (!context) throw new Error("Select parts must be used within a Select.Input");
  return context;
}

interface SelectRootProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  label?: string;
  isOptionalLabel?: boolean;
  isRequiredLabel?: boolean;
  errorText?: string;
}

const SelectRoot = ({
  children,
  className = "",
  style,
  label,
  isOptionalLabel,
  isRequiredLabel,
  errorText,
}: SelectRootProps) => {
  const t = useT("ui");
  const generatedId = useId();
  const [fieldId, setFieldId] = useState(generatedId);

  return (
    <SelectFieldContext.Provider value={{ fieldId, useFieldId: setFieldId }}>
      <div className={`${styles.inputRoot} ${className}`} style={style}>
        <div className={styles.labelWrapper}>
          {label && (
            <label className={styles.label} htmlFor={fieldId}>
              {label}
              {isRequiredLabel && <span className={styles.requiredLabel}>*</span>}
            </label>
          )}
          {isOptionalLabel && <span className={styles.optionalLabel}>{t("field.optional")}</span>}
        </div>
        {children}
        {errorText && <span className={styles.errorMessage}>{errorText}</span>}
      </div>
    </SelectFieldContext.Provider>
  );
};

interface SelectInputProps {
  value?: string;
  onValueChange?: (value: string) => void;
  // Passing values (instead of value) turns the field into a multi select.
  values?: string[];
  onValuesChange?: (values: string[]) => void;
  // Multi select only: chips past this collapse into a "+N" badge; unset shows every chip.
  maxVisibleChips?: number;
  options?: SelectOption[] | readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  /** Its options are still being read: the trigger says so and stays shut until they arrive. */
  loading?: boolean;
  hasError?: boolean;
  id?: string;
  className?: string;
  ariaLabel?: string;
  /** A short name in front of the value, for a filter that stands without a label: "Framework All".
   *  With values, the trigger then sums the picks up ("Framework 2 selected") instead of showing chips. */
  prefix?: string;
  children?: ReactNode;
}

const MENU_MAX_HEIGHT = 320;
const VIEWPORT_GUTTER = 8;

function SelectInput({
  value = "",
  onValueChange,
  values,
  onValuesChange,
  maxVisibleChips,
  options = [],
  placeholder: ownPlaceholder,
  disabled = false,
  loading = false,
  hasError = false,
  id,
  className = "",
  ariaLabel,
  prefix,
  children,
}: SelectInputProps) {
  const t = useT("ui");
  const placeholder = ownPlaceholder ?? t("select.placeholder");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [actionIds, setActionIds] = useState<string[]>([]);
  const [searchMounted, setSearchMounted] = useState(false);
  const runners = useRef(new Map<string, () => void>());
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const position = usePopoverPosition(open, triggerRef, MENU_MAX_HEIGHT);
  const [menuShift, setMenuShift] = useState(0);
  const listId = useId();
  // The trigger carries the id Root's label points at — a button is a labelable element.
  const fieldId = useSelectFieldId(id);

  const multiple = values !== undefined;
  const picked = useMemo(() => values ?? [], [values]);

  // An empty value means "nothing picked" even when an option carries it (a "None" entry).
  const selected = useMemo(
    () => (value ? (options.find((o) => o.value === value) ?? null) : null),
    [options, value],
  );

  const chips = useMemo(
    () => picked.map((v) => options.find((o) => o.value === v)).filter((o) => o !== undefined),
    [options, picked],
  );

  // One over the cap would trade a chip for a "+1" badge and save nothing — collapse from two.
  const overflowing =
    maxVisibleChips !== undefined && chips.length > maxVisibleChips + 1;
  const visibleChips = overflowing ? chips.slice(0, maxVisibleChips) : chips;
  const hiddenChips = chips.length - visibleChips.length;

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [...options];
    return options.filter((o) => o.label.toLowerCase().includes(needle));
  }, [options, query]);

  // The menu grows with its labels, so near the right edge it slides left to stay on screen.
  useLayoutEffect(() => {
    const menuWidth = menuRef.current?.offsetWidth;
    if (!position || menuWidth === undefined) return;
    setMenuShift(Math.max(0, position.left + menuWidth - (window.innerWidth - VIEWPORT_GUTTER)));
  }, [position]);

  const navCount = matches.length + actionIds.length;
  // An empty list still opens: the menu says there is nothing to pick instead of a dead trigger.
  const canOpen = !disabled && !loading;

  const registerAction = useCallback((actionId: string, run: () => void) => {
    runners.current.set(actionId, run);
    setActionIds((current) => (current.includes(actionId) ? current : [...current, actionId]));
  }, []);

  const unregisterAction = useCallback((actionId: string) => {
    runners.current.delete(actionId);
    setActionIds((current) => current.filter((a) => a !== actionId));
  }, []);

  const actionIndex = useCallback(
    (actionId: string) => matches.length + actionIds.indexOf(actionId),
    [actionIds, matches.length],
  );

  const choose = useCallback(
    (option: SelectOption) => {
      if (option.disabled) return;
      if (multiple) {
        const next = picked.includes(option.value)
          ? picked.filter((v) => v !== option.value)
          : [...picked, option.value];
        onValuesChange?.(next);
        return;
      }
      onValueChange?.(option.value);
      setOpen(false);
      triggerRef.current?.focus();
    },
    [multiple, onValueChange, onValuesChange, picked],
  );

  const runActive = useCallback(() => {
    if (activeIndex < matches.length) {
      const option = matches[activeIndex];
      if (option) choose(option);
      return;
    }
    const actionId = actionIds[activeIndex - matches.length];
    if (!actionId) return;
    runners.current.get(actionId)?.();
    setOpen(false);
  }, [actionIds, activeIndex, choose, matches]);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (navCount === 0) return;
      setActiveIndex((current) => {
        let next = current;
        for (let i = 0; i < navCount; i++) {
          next = (next + direction + navCount) % navCount;
          const option = matches[next];
          if (!option || !option.disabled) return next;
        }
        return current;
      });
    },
    [matches, navCount],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (!open) {
        if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
          if (!canOpen) return;
          event.preventDefault();
          setOpen(true);
        }
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        step(1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        step(-1);
      } else if (event.key === "Enter") {
        event.preventDefault();
        runActive();
      } else if (event.key === "Escape" || event.key === "Tab") {
        // It closes the list, and not what the list stands in as well.
        if (event.key === "Escape" && open) event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    },
    [canOpen, open, runActive, step],
  );

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const selectedIndex = options.findIndex((o) => o.value === value);
    setActiveIndex(selectedIndex > -1 ? selectedIndex : 0);
  }, [open, options, value]);

  useEffect(() => {
    if (!open || !searchMounted) return;
    requestAnimationFrame(() => searchRef.current?.focus());
  }, [open, searchMounted]);

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(navCount - 1, 0)));
  }, [navCount]);

  const context: SelectContextValue = {
    value,
    values: picked,
    multiple,
    open,
    disabled,
    query,
    matches,
    total: options.length,
    activeIndex,
    listId,
    searchRef,
    setQuery,
    setActiveIndex,
    setOpen,
    setSearchMounted,
    choose,
    registerAction,
    unregisterAction,
    actionIndex,
    handleKeyDown,
  };

  const menu = open && position && (
    <div
      ref={menuRef}
      className={styles.menu}
      style={
        {
          position: "fixed",
          left: Math.max(VIEWPORT_GUTTER, position.left - menuShift),
          "--select-trigger-width": `${position.width}px`,
          top: position.top,
          bottom: position.bottom,
          maxHeight: MENU_MAX_HEIGHT,
        } as CSSProperties
      }>
      {children ?? (
        <>
          <SelectOptions />
          {multiple && prefix && picked.length > 0 && (
            <SelectFooter onSelect={() => onValuesChange?.([])}>{t("select.clear")}</SelectFooter>
          )}
        </>
      )}
    </div>
  );

  return (
    <SelectContext.Provider value={context}>
      <div className={`${styles.root} ${className}`}>
        <button
          ref={triggerRef}
          type="button"
          id={fieldId}
          disabled={disabled || loading}
          aria-busy={loading || undefined}
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          className={`${styles.trigger} ${open ? styles.triggerOpen : ""} ${
            hasError ? styles.triggerError : ""
          } ${multiple && !prefix ? styles.triggerMulti : ""}`}
          onClick={() => canOpen && setOpen(!open)}
          onKeyDown={handleKeyDown}>
          {multiple && prefix ? (
            <>
              <span className={styles.triggerPrefix}>{prefix}</span>
              <span className={`${styles.triggerValue} ${styles.triggerValuePrefixed}`}>
                {chips.length === 1 ? (
                  <span className={styles.triggerSummary}>
                    {chips[0]!.icon && <span className={styles.optionIcon}>{chips[0]!.icon}</span>}
                    {chips[0]!.label}
                  </span>
                ) : chips.length > 1 ? (
                  t("select.pickedCount", { count: chips.length })
                ) : (
                  placeholder
                )}
              </span>
            </>
          ) : multiple ? (
            chips.length === 0 ? (
              <span className={styles.triggerPlaceholder}>{placeholder}</span>
            ) : (
              <span className={styles.chips}>
                {visibleChips.map((option) => (
                  <span key={option.value} className={styles.chip}>
                    {option.icon && <span className={styles.optionIcon}>{option.icon}</span>}
                    {option.label}
                    <span
                      role="button"
                      aria-label={t("chips.remove", { entry: option.label })}
                      className={styles.chipRemove}
                      onClick={(event) => {
                        event.stopPropagation();
                        onValuesChange?.(picked.filter((v) => v !== option.value));
                      }}>
                      <X size={11} />
                    </span>
                  </span>
                ))}
                {hiddenChips > 0 && (
                  <span className={styles.chipOverflow}>+{hiddenChips}</span>
                )}
              </span>
            )
          ) : (
            <>
              {prefix && <span className={styles.triggerPrefix}>{prefix}</span>}
              <span
                className={`${selected ? styles.triggerValue : styles.triggerPlaceholder} ${prefix ? styles.triggerValuePrefixed : ""}`}>
                {selected ? selected.label : placeholder}
              </span>
            </>
          )}
          {loading ? (
            <Loader2 size={15} className={`${styles.chevron} ${styles.chevronBusy}`} />
          ) : (
            <ChevronDown size={15} className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`} />
          )}
        </button>
        {typeof document !== "undefined" && menu
          ? // Into the surrounding <dialog>: from <body> the menu sits behind the top layer, inert.
            createPortal(menu, triggerRef.current?.closest("dialog") ?? document.body)
          : null}
      </div>
    </SelectContext.Provider>
  );
}

interface SelectSearchProps {
  placeholder?: string;
  children?: ReactNode;
  className?: string;
}

const SelectSearch = ({ placeholder, children, className = "" }: SelectSearchProps) => {
  const { query, setQuery, searchRef, setSearchMounted, handleKeyDown, listId } = useSelectContext();
  const t = useT("ui");

  useEffect(() => {
    setSearchMounted(true);
    return () => setSearchMounted(false);
  }, [setSearchMounted]);

  return (
    <div className={`${styles.searchRow} ${className}`}>
      <Search size={13} className={styles.searchIcon} />
      <input
        ref={searchRef}
        className={styles.search}
        value={query}
        placeholder={placeholder ?? t("select.search")}
        aria-controls={listId}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      {children}
    </div>
  );
};

interface SelectCounterProps {
  format?: (matches: number, total: number) => string;
  className?: string;
}

const SelectCounter = ({ format, className = "" }: SelectCounterProps) => {
  const { matches, total } = useSelectContext();
  const t = useT("ui");
  const text = format
    ? format(matches.length, total)
    : t("select.counter", { matches: matches.length, total });
  return <span className={`${styles.counter} ${className}`}>{text}</span>;
};

interface SelectOptionsProps {
  emptyText?: string;
  className?: string;
}

const SelectOptions = ({ emptyText, className = "" }: SelectOptionsProps) => {
  const { matches, total, value, values, multiple, query, activeIndex, setActiveIndex, choose, listId } =
    useSelectContext();
  const t = useT("ui");

  if (matches.length === 0) {
    return (
      <div className={styles.empty} role="status">
        {emptyText ?? t(total === 0 ? "select.noOptions" : "select.noMatches")}
      </div>
    );
  }

  return (
    <div
      id={listId}
      role="listbox"
      aria-multiselectable={multiple || undefined}
      className={`${styles.list} ${className}`}>
      {matches.map((option, index) => (
        <Fragment key={option.value}>
          {option.group && option.group !== matches[index - 1]?.group && (
            <div className={styles.groupLabel}>{option.group}</div>
          )}
          <SelectOptionRow
            option={option}
            active={index === activeIndex}
            selected={multiple ? values.includes(option.value) : option.value === value}
            multiple={multiple}
            query={query}
            onHover={() => setActiveIndex(index)}
            onSelect={() => choose(option)}
          />
        </Fragment>
      ))}
    </div>
  );
};

interface SelectOptionRowProps {
  option: SelectOption;
  active: boolean;
  selected: boolean;
  multiple?: boolean;
  query: string;
  onHover: () => void;
  onSelect: () => void;
}

const SelectOptionRow = ({
  option,
  active,
  selected,
  multiple = false,
  query,
  onHover,
  onSelect,
}: SelectOptionRowProps) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div
      ref={ref}
      role="option"
      aria-selected={selected}
      aria-disabled={option.disabled}
      className={`${styles.option} ${active ? styles.optionActive : ""} ${
        option.disabled ? styles.optionDisabled : ""
      }`}
      onMouseEnter={onHover}
      onClick={onSelect}>
      {multiple ? (
        <span className={`${styles.box} ${selected ? styles.boxChecked : ""}`}>
          {selected && <Check size={11} />}
        </span>
      ) : (
        <span className={styles.check}>{selected && <Check size={13} />}</span>
      )}
      {option.icon && <span className={styles.optionIcon}>{option.icon}</span>}
      <span className={styles.optionLabel}>{highlight(option.label, query)}</span>
      {option.hint && (
        <span className={styles.optionHint} title={option.hint}>
          {option.hint}
        </span>
      )}
    </div>
  );
};

function highlight(label: string, query: string) {
  const needle = query.trim();
  if (!needle) return label;
  const start = label.toLowerCase().indexOf(needle.toLowerCase());
  if (start === -1) return label;
  const end = start + needle.length;
  return (
    <>
      {label.slice(0, start)}
      <span className={styles.match}>{label.slice(start, end)}</span>
      {label.slice(end)}
    </>
  );
}

interface SelectFooterProps {
  children: ReactNode;
  onSelect: () => void;
  icon?: ReactNode;
  className?: string;
}

const SelectFooter = ({ children, onSelect, icon, className = "" }: SelectFooterProps) => {
  const { activeIndex, setActiveIndex, setOpen, registerAction, unregisterAction, actionIndex } =
    useSelectContext();
  const id = useId();
  const runRef = useRef(onSelect);
  runRef.current = onSelect;

  // Register the callback through a ref: an inline onSelect prop would re-register every render.
  useEffect(() => {
    registerAction(id, () => runRef.current());
    return () => unregisterAction(id);
  }, [id, registerAction, unregisterAction]);

  const index = actionIndex(id);

  return (
    <>
      <span className={styles.divider} />
      <button
        type="button"
        className={`${styles.footer} ${
          index === activeIndex ? styles.footerActive : ""
        } ${className}`}
        onMouseEnter={() => index > -1 && setActiveIndex(index)}
        onClick={() => {
          onSelect();
          setOpen(false);
        }}>
        {icon}
        {children}
      </button>
    </>
  );
};

interface SelectKeysProps {
  children?: ReactNode;
  className?: string;
}

const SelectKeys = ({ children, className = "" }: SelectKeysProps) => {
  const t = useT("ui");
  return (
    <>
      <span className={styles.divider} />
      <div className={`${styles.keys} ${className}`}>
      {children ?? (
        <>
          <kbd className={styles.key}>↑↓</kbd>
          <span>{t("select.navigate")}</span>
          <kbd className={styles.key}>↵</kbd>
          <span>{t("select.choose")}</span>
        </>
        )}
      </div>
    </>
  );
};

interface SelectMessageProps {
  children?: ReactNode;
  className?: string;
}

const SelectError = ({ children, className = "" }: SelectMessageProps) => {
  if (!children) return null;
  return <span className={`${styles.errorMessage} ${className}`}>{children}</span>;
};

const SelectHelper = ({ children, className = "" }: SelectMessageProps) => {
  if (!children) return null;
  return <span className={`${styles.helperText} ${className}`}>{children}</span>;
};

interface SelectActionProps {
  children: ReactNode;
  // Gets the currently listed options, so it acts on the search result, not the full list.
  onClick: (matches: SelectOption[]) => void;
  className?: string;
}

// Loose context on purpose: an Action also sits beside Select.Input, outside any Select context.
const SelectAction = ({ children, onClick, className = "" }: SelectActionProps) => {
  const context = useContext(SelectContext);
  return (
    <button
      type="button"
      className={`${styles.actionLink} ${className}`}
      onClick={() => onClick(context?.matches ?? [])}>
      {children}
    </button>
  );
};

SelectRoot.displayName = "SelectRoot";
SelectInput.displayName = "SelectInput";
SelectSearch.displayName = "SelectSearch";
SelectCounter.displayName = "SelectCounter";
SelectOptions.displayName = "SelectOptions";
SelectOptionRow.displayName = "SelectOptionRow";
SelectFooter.displayName = "SelectFooter";
SelectKeys.displayName = "SelectKeys";
SelectError.displayName = "SelectError";
SelectHelper.displayName = "SelectHelper";
SelectAction.displayName = "SelectAction";

const Select = Object.assign(SelectRoot, {
  Root: SelectRoot,
  Input: SelectInput,
  Search: SelectSearch,
  Counter: SelectCounter,
  Options: SelectOptions,
  Footer: SelectFooter,
  Keys: SelectKeys,
  Error: SelectError,
  Helper: SelectHelper,
  Action: SelectAction,
});

export default Select;
