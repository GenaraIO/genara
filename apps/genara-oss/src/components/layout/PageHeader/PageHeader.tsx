import { ReactNode } from "react";
import styles from "./PageHeader.module.scss";

export interface PageHeaderProps {
  title: string;
  /** How many items the page lists, shown as a small badge after the title. */
  count?: number;
  subtitle?: ReactNode;
  actions?: ReactNode;
}

export default function PageHeader({ title, count, subtitle, actions }: PageHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.headerText}>
        <h1 className={styles.title}>
          {title}
          {count !== undefined && <span className={styles.count}>{count}</span>}
        </h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}
