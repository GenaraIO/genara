"use client";

import { Component, Fragment, type ReactNode } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";
import {
  errorText,
  hasMessage,
  resolveErrorText,
  translate,
  type ErrorCode,
  type MessageKey,
} from "@/i18n";
import { toast } from "@/store/toastStore";
import styles from "./ErrorBoundary.module.scss";

export interface ErrorBoundaryProps {
  children: ReactNode;
  /** Names the crashed part in the log and in the toast — "Integrations", "Import step". */
  label: string;
  /** "toast" renders nothing and only notifies — for decoration that may vanish. */
  variant?: "inline" | "toast";
  /** Shown instead of the generic line when this part knows what it was doing. */
  code?: ErrorCode;
  /** Replaces the built-in fallback entirely; gets a retry it can wire to a button. */
  fallback?: (_retry: () => void) => ReactNode;
  onError?: (_error: Error) => void;
}

interface State {
  error: Error | null;
  /** Remounts the subtree on retry, so a component that crashed in render starts clean. */
  attempt: number;
}

// Without it the nearest boundary is app/error.tsx (whole page) or global-error.tsx (no theme).
export default class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  state: State = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    const { label, variant = "inline", code, onError } = this.props;

    console.error(`[${label}] render error:`, error, info.componentStack);
    onError?.(error);

    if (variant === "toast") {
      // The label stays English for the log; the toast names the part in the reader's language.
      toast.error(resolveErrorText(code, undefined, "ERR_CLIENT_PART_UNAVAILABLE"), {
        detail: hasMessage("ui", `boundary.${label}`)
          ? translate("ui", `boundary.${label}` as MessageKey<"ui">)
          : label,
      });
    }
  }

  private retry = () => {
    this.setState((previous) => ({ error: null, attempt: previous.attempt + 1 }));
  };

  render() {
    const { children, variant = "inline", code, fallback } = this.props;
    const { error, attempt } = this.state;

    // Fragment, not a div: a wrapper would break the flex and grid parents it is dropped into.
    if (error === null) return <Fragment key={attempt}>{children}</Fragment>;
    if (fallback !== undefined) return fallback(this.retry);
    if (variant === "toast") return null;

    return (
      <div className={styles.inline} role="alert">
        <TriangleAlert size={15} className={styles.icon} aria-hidden />
        <span className={styles.text}>
          {resolveErrorText(code, undefined, "ERR_CLIENT_PART_UNAVAILABLE")}
        </span>
        <button type="button" className={styles.retry} onClick={this.retry}>
          <RotateCw size={13} aria-hidden />
          {errorText("ERR_CLIENT_RETRY_ACTION")}
        </button>
      </div>
    );
  }
}
