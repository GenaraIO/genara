"use client";

import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import styles from "./Radio.module.scss";

interface RadioRootProps {
  children: ReactNode;
  className?: string;
}

const RadioRoot = ({ children, className = "" }: RadioRootProps) => (
  <label className={`${styles.root} ${className}`}>{children}</label>
);

type RadioInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type">;

const RadioInput = forwardRef<HTMLInputElement, RadioInputProps>(({ className = "", ...props }, ref) => (
  <input ref={ref} type="radio" className={`${styles.input} ${className}`} {...props} />
));

interface RadioIndicatorProps {
  /** Destructive for a choice inside a delete flow, so the mark matches its red card. */
  tone?: "default" | "destructive";
  className?: string;
}

const RadioIndicator = ({ tone = "default", className = "" }: RadioIndicatorProps) => (
  <span
    className={`${styles.indicator} ${tone === "destructive" ? styles.destructive : ""} ${className}`}
    aria-hidden="true"
  />
);

interface RadioLabelProps {
  children?: ReactNode;
  className?: string;
}

const RadioLabel = ({ children, className = "" }: RadioLabelProps) => {
  if (!children) return null;
  return <span className={`${styles.label} ${className}`}>{children}</span>;
};

RadioRoot.displayName = "RadioRoot";
RadioInput.displayName = "RadioInput";
RadioIndicator.displayName = "RadioIndicator";
RadioLabel.displayName = "RadioLabel";

const Radio = Object.assign(RadioRoot, {
  Input: RadioInput,
  Indicator: RadioIndicator,
  Label: RadioLabel,
});

export default Radio;
