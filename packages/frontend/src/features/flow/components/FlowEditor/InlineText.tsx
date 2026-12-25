"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./FlowEditor.module.scss";

type Props = {
  value: string;
  label: string;
  placeholder?: string;
  maxLength: number;
  /** The name of the page rather than a text on it. */
  heading?: boolean;
  /** Every letter counts, not only what stands there at the end. */
  live?: boolean;
  errorText?: string;
  /** False when it was refused: what was typed stays, to be corrected. */
  onCommit: (value: string) => void | Promise<boolean>;
};

/** A text that is changed where it stands: Enter or leaving it keeps the change, Escape takes it back. */
export default function InlineText({ value, label, placeholder, maxLength, heading = false, live = false, errorText, onCommit }: Props) {
  const [text, setText] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const shown = text ?? value;
  // Taken back, the text is the one that was fine.
  const problem = live || text !== null ? errorText : undefined;

  // As high as its lines.
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "0";
    element.style.height = `${element.scrollHeight}px`;
  }, [shown]);

  return (
    <div className={styles.inline}>
      <textarea
        ref={field}
        rows={1}
        className={heading ? styles.name : styles.description}
        value={shown}
        aria-label={label}
        aria-invalid={problem !== undefined}
        placeholder={placeholder}
        maxLength={maxLength}
        onChange={(event) => {
          const next = heading ? event.target.value.replace(/\n/g, " ") : event.target.value;
          setText(next);
          if (live) void onCommit(next);
        }}
        onBlur={async () => {
          if (text !== null && text.trim() !== value && (await onCommit(text.trim())) === false) return;
          setText(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            // Leaving the field must find nothing to keep.
            setText(null);
            requestAnimationFrame(() => field.current?.blur());
          }
          if (event.key === "Enter" && (heading || event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />
      {problem && <span className={styles.error}>{problem}</span>}
    </div>
  );
}
