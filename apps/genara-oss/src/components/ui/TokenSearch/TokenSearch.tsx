"use client";

import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { X } from "lucide-react";
import styles from "./TokenSearch.module.scss";

type TokenSearchContextValue = {
  listId: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  active: number;
  setActive: (index: number) => void;
  optionCount: number;
  registerOption: (index: number, select: () => void) => () => void;
  selectActive: () => boolean;
  inputRef: RefObject<HTMLInputElement | null>;
};

const TokenSearchContext = createContext<TokenSearchContextValue | undefined>(undefined);

function useTokenSearch() {
  const context = useContext(TokenSearchContext);
  if (!context) throw new Error("TokenSearch parts must be used within TokenSearch.Root");
  return context;
}

interface TokenSearchRootProps {
  children: ReactNode;
  /** How many options the menu shows now; the arrow keys walk 0..optionCount-1. */
  optionCount: number;
  className?: string;
}

const TokenSearchRoot = ({ children, optionCount, className = "" }: TokenSearchRootProps) => {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const options = useRef(new Map<number, () => void>());
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const current = active < optionCount ? active : 0;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const registerOption = useCallback((index: number, select: () => void) => {
    options.current.set(index, select);
    return () => {
      if (options.current.get(index) === select) options.current.delete(index);
    };
  }, []);

  const selectActive = useCallback(() => {
    const select = options.current.get(current);
    if (!open || optionCount === 0 || !select) return false;
    select();
    return true;
  }, [current, open, optionCount]);

  return (
    <TokenSearchContext.Provider
      value={{
        listId,
        open,
        setOpen,
        active: current,
        setActive,
        optionCount,
        registerOption,
        selectActive,
        inputRef,
      }}>
      <div ref={rootRef} className={`${styles.root} ${className}`}>
        {children}
      </div>
    </TokenSearchContext.Provider>
  );
};

interface TokenSearchFieldProps {
  children: ReactNode;
  className?: string;
}

const TokenSearchField = ({ children, className = "" }: TokenSearchFieldProps) => {
  const { inputRef } = useTokenSearch();
  return (
    <div
      className={`${styles.field} ${className}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          inputRef.current?.focus();
        }
      }}>
      {children}
    </div>
  );
};

interface TokenSearchTokenProps {
  children: ReactNode;
  /** A short key in front of the value, such as `lang`. */
  prefix?: string;
  removeLabel: string;
  onRemove: () => void;
}

const TokenSearchToken = ({ children, prefix, removeLabel, onRemove }: TokenSearchTokenProps) => (
  <span className={styles.token}>
    {prefix && <span className={styles.tokenPrefix}>{prefix}</span>}
    <span className={styles.tokenValue}>{children}</span>
    <button
      type="button"
      className={styles.tokenRemove}
      aria-label={removeLabel}
      onClick={onRemove}>
      <X size={11} aria-hidden="true" />
    </button>
  </span>
);

interface TokenSearchInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "role"
> {
  /** Backspace in an empty field: usually drops the last token. */
  onRemoveLast?: () => void;
}

const TokenSearchInput = forwardRef<HTMLInputElement, TokenSearchInputProps>(
  ({ onRemoveLast, onKeyDown, onChange, onFocus, className = "", ...props }, ref) => {
    const { listId, open, setOpen, active, setActive, optionCount, selectActive, inputRef } =
      useTokenSearch();
    useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);
    const expanded = open && optionCount > 0;

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (!expanded) {
          setOpen(true);
          return;
        }
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive((active + step + optionCount) % optionCount);
      } else if ((event.key === "Enter" || event.key === "Tab") && expanded) {
        if (selectActive()) event.preventDefault();
      } else if (event.key === "Escape" && expanded) {
        event.preventDefault();
        setOpen(false);
      } else if (event.key === "Backspace" && event.currentTarget.value === "" && onRemoveLast) {
        onRemoveLast();
      }
    };

    return (
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded ? `${listId}-${active}` : undefined}
        className={`${styles.input} ${className}`}
        onKeyDown={handleKeyDown}
        onChange={(event) => {
          setOpen(true);
          setActive(0);
          onChange?.(event);
        }}
        onFocus={(event) => {
          setOpen(true);
          onFocus?.(event);
        }}
        {...props}
      />
    );
  },
);

TokenSearchInput.displayName = "TokenSearchInput";

interface TokenSearchMenuProps {
  children: ReactNode;
  className?: string;
}

const TokenSearchMenu = ({ children, className = "" }: TokenSearchMenuProps) => {
  const { listId, open, optionCount } = useTokenSearch();
  if (!open || optionCount === 0) return null;
  return (
    <div id={listId} role="listbox" className={`${styles.menu} ${className}`}>
      {children}
    </div>
  );
};

interface TokenSearchGroupProps {
  label: string;
  children: ReactNode;
}

const TokenSearchGroup = ({ label, children }: TokenSearchGroupProps) => (
  <div role="group" aria-label={label} className={styles.group}>
    <span className={styles.groupLabel} aria-hidden="true">
      {label}
    </span>
    {children}
  </div>
);

interface TokenSearchOptionProps {
  /** The option's place in the whole menu, counted from 0 across all groups. */
  index: number;
  onSelect: () => void;
  icon?: ReactNode;
  label: ReactNode;
  /** Muted text after the label, such as a key or examples. */
  hint?: ReactNode;
  /** Right-aligned, such as a count. */
  aside?: ReactNode;
}

const TokenSearchOption = ({
  index,
  onSelect,
  icon,
  label,
  hint,
  aside,
}: TokenSearchOptionProps) => {
  const { listId, active, setActive, registerOption } = useTokenSearch();
  useEffect(() => registerOption(index, onSelect), [index, onSelect, registerOption]);
  const isActive = active === index;
  return (
    <div
      id={`${listId}-${index}`}
      role="option"
      aria-selected={isActive}
      className={`${styles.option} ${isActive ? styles.optionActive : ""}`}
      onPointerEnter={() => setActive(index)}
      onPointerDown={(event) => event.preventDefault()}
      onClick={onSelect}>
      {icon && <span className={styles.optionIcon}>{icon}</span>}
      <span className={styles.optionLabel}>{label}</span>
      {hint && <span className={styles.optionHint}>{hint}</span>}
      {aside !== undefined && <span className={styles.optionAside}>{aside}</span>}
    </div>
  );
};

interface TokenSearchHintProps {
  children: ReactNode;
}

const TokenSearchHint = ({ children }: TokenSearchHintProps) => (
  <p className={styles.hint}>{children}</p>
);

TokenSearchRoot.displayName = "TokenSearch";
TokenSearchField.displayName = "TokenSearchField";
TokenSearchToken.displayName = "TokenSearchToken";
TokenSearchMenu.displayName = "TokenSearchMenu";
TokenSearchGroup.displayName = "TokenSearchGroup";
TokenSearchOption.displayName = "TokenSearchOption";
TokenSearchHint.displayName = "TokenSearchHint";

const TokenSearch = Object.assign(TokenSearchRoot, {
  Root: TokenSearchRoot,
  Field: TokenSearchField,
  Token: TokenSearchToken,
  Input: TokenSearchInput,
  Menu: TokenSearchMenu,
  Group: TokenSearchGroup,
  Option: TokenSearchOption,
  Hint: TokenSearchHint,
});

export default TokenSearch;
