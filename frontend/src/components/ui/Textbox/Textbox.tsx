"use client";
import React, {
  InputHTMLAttributes,
  ReactNode,
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Search } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./Textbox.module.scss";

// Root owns the id htmlFor points at; a part with its own id reports it back. Counter uses the
// same channel: the field reports its length, the counter the id for aria-describedby.
type TextboxContextValue = {
  fieldId: string;
  useFieldId: (id: string) => void;
  valueLength: number;
  reportLength: (length: number) => void;
  countId?: string;
  registerCount: (id: string | undefined) => void;
};

const TextboxContext = createContext<TextboxContextValue | undefined>(undefined);

function useFieldIdFor(ownId?: string): string | undefined {
  const context = useContext(TextboxContext);
  useEffect(() => {
    if (ownId) context?.useFieldId(ownId);
  }, [context, ownId]);
  return ownId ?? context?.fieldId;
}

// Only a controlled field is counted; an uncontrolled one stays silent rather than miscount.
function useReportedLength(value: unknown) {
  const context = useContext(TextboxContext);
  const report = context?.reportLength;
  const length = typeof value === "string" ? value.length : undefined;
  useEffect(() => {
    if (report && length !== undefined) report(length);
  }, [report, length]);
  return context?.countId;
}

interface TextboxRootProps {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  label?: string;
  isOptionalLabel?: boolean;
  isRequiredLabel?: boolean;
  errorText?: string;
}

const TextboxRoot = ({
  children,
  className = "",
  style,
  label,
  isOptionalLabel,
  isRequiredLabel,
  errorText,
}: TextboxRootProps) => {
  const t = useT("ui");
  const generatedId = useId();
  const [fieldId, setFieldId] = useState(generatedId);
  const [valueLength, setValueLength] = useState(0);
  const [countId, setCountId] = useState<string | undefined>(undefined);

  const context = useMemo(
    () => ({
      fieldId,
      useFieldId: setFieldId,
      valueLength,
      reportLength: setValueLength,
      countId,
      registerCount: setCountId,
    }),
    [fieldId, valueLength, countId],
  );

  return (
    <TextboxContext.Provider value={context}>
      <div
        className={`
      ${styles.inputRoot} ${className}
    `}
        style={style}>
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
    </TextboxContext.Provider>
  );
};

interface TextboxInputWrapperProps {
  children: ReactNode;
  className?: string;
  hasError?: boolean;
  disabled?: boolean;
  // Borderless cell for a table or grid; the border shows on hover, focus and error.
  cell?: boolean;
}

const TextboxInputWrapper = ({
  children,
  className = "",
  hasError = false,
  disabled = false,
  cell = false,
}: TextboxInputWrapperProps) => {
  return (
    <div
      className={`${styles.inputWrapper} ${className} ${hasError ? styles.error : ""} ${
        disabled ? styles.disabled : ""
      } ${cell ? styles.cell : ""} `}>
      {children}
    </div>
  );
};

const describedBy = (own: string | undefined, countId: string | undefined) =>
  [own, countId].filter(Boolean).join(" ") || undefined;

interface TextboxInputProps extends InputHTMLAttributes<HTMLInputElement> {
  className?: string;
  // Monospace for names of columns, keys and other identifiers.
  mono?: boolean;
}

const TextboxInput = forwardRef<HTMLInputElement, TextboxInputProps>(
  ({ className = "", mono = false, ...props }, ref) => {
    const id = useFieldIdFor(props.id);
    const countId = useReportedLength(props.value);
    return (
      <input
        ref={ref}
        id={id}
        className={`${styles.input} ${mono ? styles.mono : ""} ${className}`}
        {...props}
        aria-describedby={describedBy(props["aria-describedby"], countId)}
      />
    );
  },
);

type TextboxSearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className"> & {
  // Placement of the whole field (flex, width); its look is the component's.
  className?: string;
};

const TextboxSearchField = forwardRef<HTMLInputElement, TextboxSearchFieldProps>(
  ({ className = "", ...props }, ref) => (
    <TextboxInputWrapper className={`${styles.searchField} ${className}`}>
      <Search size={18} className={styles.searchIcon} aria-hidden="true" />
      <TextboxInput ref={ref} type="text" {...props} />
    </TextboxInputWrapper>
  ),
);
TextboxSearchField.displayName = "TextboxSearchField";

interface TextboxTextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  className?: string;
}

const TextArea = forwardRef<HTMLTextAreaElement, TextboxTextAreaProps>(
  ({ className = "", ...props }, ref) => {
    const id = useFieldIdFor(props.id);
    const countId = useReportedLength(props.value);
    return (
      <textarea
        ref={ref}
        id={id}
        className={`${styles.inputWrapper} ${styles.textArea} ${className}`}
        {...props}
        aria-describedby={describedBy(props["aria-describedby"], countId)}
      />
    );
  },
);

interface TextboxCounterProps {
  /** The schema's bound — read it with `fieldLimits(...)`, never typed in as a number. */
  limit: number | undefined;
  /** Fraction of the limit the count stays hidden below. */
  threshold?: number;
  /** Only for a field standing outside a `Root`, which has no context to report its length. */
  value?: string;
  className?: string;
}

// No `maxlength`: a hard cap silently truncates a paste, so validation rejects it instead.
// Debounced live region: announcing every keystroke floods the speech queue.
const ANNOUNCE_DELAY_MS = 1000;

const TextboxCounter = ({
  limit,
  threshold = 0.75,
  value,
  className = "",
}: TextboxCounterProps) => {
  const context = useContext(TextboxContext);
  const t = useT("ui");
  const generatedId = useId();
  const register = context?.registerCount;
  const length = value !== undefined ? value.length : (context?.valueLength ?? 0);
  const [announced, setAnnounced] = useState<number | null>(null);

  useEffect(() => {
    if (limit === undefined) return;
    register?.(generatedId);
    return () => register?.(undefined);
  }, [register, generatedId, limit]);

  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(length), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [length]);

  if (limit === undefined) return null;

  const over = length - limit;
  // Below the threshold the text never changes, so opening a form announces nothing.
  const announcement =
    announced === null || announced < limit * threshold
      ? t("textbox.limit", { limit })
      : announced > limit
        ? t("textbox.tooMany", { count: announced - limit })
        : t("textbox.remaining", { count: limit - announced });

  return (
    <>
      <span id={generatedId} className={styles.srOnly} aria-live="polite">
        {announcement}
      </span>
      {length >= limit * threshold && (
        <span
          aria-hidden="true"
          className={`${styles.counter} ${over > 0 ? styles.counterOver : ""} ${className}`}>
          {length}/{limit}
        </span>
      )}
    </>
  );
};

interface TextboxTriggerProps {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}

const TextboxTrigger = ({
  children,
  onClick,
  className = "",
  disabled = false,
  "aria-label": ariaLabel,
}: TextboxTriggerProps) => {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${styles.actionButton} ${className}`}
      aria-label={ariaLabel}>
      {children}
    </button>
  );
};

interface TextboxErrorProps {
  children?: ReactNode;
  className?: string;
}

const TextboxError = ({ children, className = "" }: TextboxErrorProps) => {
  if (!children) return null;

  return <span className={`${styles.errorMessage} ${className}`}>{children}</span>;
};

interface TextboxHelperProps {
  children?: ReactNode;
  className?: string;
}

const TextboxHelper = ({ children, className = "" }: TextboxHelperProps) => {
  if (!children) return null;

  return <span className={`${styles.helperText} ${className}`}>{children}</span>;
};

interface TextboxSearchProps {
  data: { label: string; value: string }[];
  onItemSelect?: (value: { label: string; value: string }) => void;
}

const TextboxSearchBox = ({ data, onItemSelect }: TextboxSearchProps) => {
  const t = useT("ui");
  const searchboxRef = useRef<HTMLDivElement>(null);
  const inputValue = searchboxRef.current?.parentElement?.querySelector("input")?.value;
  const filteredData = data.filter((x) =>
    x.label.toLowerCase().includes(inputValue?.toLowerCase() || ""),
  );

  const onItemSelectHandler = useCallback(
    (value: { label: string; value: string }) => {
      onItemSelect?.(value);
      searchboxRef.current?.style.setProperty("display", "none");
    },
    [onItemSelect],
  );

  useEffect(() => {
    if (inputValue) {
      searchboxRef.current?.style.removeProperty("display");
    }
  }, [inputValue]);

  return (
    <div
      ref={searchboxRef}
      style={inputValue ? { display: "block" } : { display: "none" }}
      className={styles.searchBox}>
      {!filteredData.length && (
        <span className={`${styles.searchItemNotFound} `}>{t("textbox.noResults")}</span>
      )}

      {filteredData?.map((item, index) => (
        <div key={index} className={styles.searchBoxItem} onClick={() => onItemSelectHandler(item)}>
          {item.label}
        </div>
      ))}
    </div>
  );
};

TextboxInputWrapper.displayName = "TextboxInputWrapper";
TextboxTrigger.displayName = "TextboxTrigger";
TextboxError.displayName = "TextboxError";
TextboxHelper.displayName = "TextboxHelper";
TextboxInput.displayName = "TextboxInput";
TextboxCounter.displayName = "TextboxCounter";
TextboxSearchBox.displayName = "TextboxSearchBox";
TextArea.displayName = "TextArea";

const Textbox = Object.assign(TextboxRoot, {
  Root: TextboxRoot,
  InputWrapper: TextboxInputWrapper,
  Input: TextboxInput,
  SearchField: TextboxSearchField,
  TextArea: TextArea,
  Counter: TextboxCounter,
  Trigger: TextboxTrigger,
  Error: TextboxError,
  Helper: TextboxHelper,
  SearchBox: TextboxSearchBox,
});

export default Textbox;
