"use client";

import { InputHTMLAttributes, ReactNode, forwardRef } from "react";
import styles from "./Switch.module.scss";

interface SwitchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: ReactNode;
  className?: string;
  /** `chip`: a compact toggle that carries its label inside, for dense rows such as a field table. */
  variant?: "track" | "chip";
}

const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  ({ label, className = "", variant = "track", ...props }, ref) => {
    return (
      <label className={`${styles.switch} ${className}`}>
        <input ref={ref} type="checkbox" className={styles.input} {...props} />
        {variant === "chip" ? (
          <span className={styles.chip}>{label}</span>
        ) : (
          <>
            <span className={styles.track} />
            {label && <span className={styles.label}>{label}</span>}
          </>
        )}
      </label>
    );
  },
);

Switch.displayName = "Switch";

export default Switch;
