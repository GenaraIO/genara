"use client";
import {
  InputHTMLAttributes,
  ReactNode,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import styles from "./Checkbox.module.scss";

interface CheckboxRootProps {
  children: ReactNode;
  className?: string;
}

const CheckboxRoot = ({ children, className = "" }: CheckboxRootProps) => {
  return <label className={`${styles.checkboxLabel} ${className}`}>{children}</label>;
};

interface CheckboxInputProps extends InputHTMLAttributes<HTMLInputElement> {
  className?: string;
  indeterminate?: boolean;
}

const CheckboxInput = forwardRef<HTMLInputElement, CheckboxInputProps>(
  ({ className = "", indeterminate = false, ...props }, ref) => {
    const inputRef = useRef<HTMLInputElement>(null);

    useImperativeHandle(ref, () => inputRef.current as HTMLInputElement);

    // Not an attribute — the tri-state can only be set on the DOM node itself.
    useEffect(() => {
      if (inputRef.current) inputRef.current.indeterminate = indeterminate;
    }, [indeterminate]);

    return (
      <input
        ref={inputRef}
        type="checkbox"
        className={`${styles.checkboxInput} ${className}`}
        {...props}
      />
    );
  },
);

CheckboxInput.displayName = "CheckboxInput";

interface CheckboxIndicatorProps {
  className?: string;
}

const CheckboxIndicator = ({ className = "" }: CheckboxIndicatorProps) => {
  return <span className={`${styles.checkmark} ${className}`} />;
};

interface CheckboxLabelProps {
  children?: ReactNode;
  className?: string;
}

const CheckboxLabel = ({ children, className = "" }: CheckboxLabelProps) => {
  if (!children) return null;
  return <span className={`${styles.label} ${className}`}>{children}</span>;
};

const Checkbox = Object.assign(CheckboxRoot, {
  Input: CheckboxInput,
  Indicator: CheckboxIndicator,
  Label: CheckboxLabel,
});

export default Checkbox;
