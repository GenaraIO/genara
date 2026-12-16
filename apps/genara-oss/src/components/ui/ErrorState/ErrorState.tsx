import { ReactNode } from "react";
import styles from "./ErrorState.module.scss";

export interface ErrorStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  /** "danger" paints the icon in the destructive colour — for a crash, not for a missing page. */
  tone?: "neutral" | "danger";
  children?: ReactNode;
}

export default function ErrorState({
  icon,
  title,
  description,
  tone = "neutral",
  children,
}: ErrorStateProps) {
  return (
    <div className={styles.container}>
      <div className={`${styles.icon} ${tone === "danger" ? styles.danger : ""}`}>{icon}</div>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.description}>{description}</p>
      {children ? <div className={styles.actions}>{children}</div> : null}
    </div>
  );
}
